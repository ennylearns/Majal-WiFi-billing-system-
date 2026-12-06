import { describe, expect, it, vi } from 'vitest'
import type { User } from '../../types'
import { createHttpClient } from '../http/httpClient'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from '../http/types'
import { createAdminAuthModule } from './adminAuthModule'
import { createBrowserAdminAuthStorage } from './browserAdapters'
import { createHttpAdminAuthTransport } from './httpTransport'
import type { AdminAuthModule, StorageLike } from './types'

function createStubHttpTransport(
  responder: (request: HttpTransportRequest) => Promise<HttpTransportResponse> | HttpTransportResponse
): {
  transport: HttpTransport
  requests: HttpTransportRequest[]
} {
  const requests: HttpTransportRequest[] = []
  const transport: HttpTransport = async (request) => {
    requests.push(request)
    return responder(request)
  }
  return { transport, requests }
}

function createMemoryStorageLike(initial: Record<string, string> = {}): StorageLike & {
  snapshot: () => Record<string, string>
} {
  const store = new Map<string, string>(Object.entries(initial))
  return {
    getItem(key) {
      return store.get(key) ?? null
    },
    setItem(key, value) {
      store.set(key, value)
    },
    removeItem(key) {
      store.delete(key)
    },
    snapshot() {
      return Object.fromEntries(store.entries())
    },
  }
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'admin-1',
    email: 'admin@majalisp.com',
    phone: '0712345678',
    role: 'ADMIN',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function createWiredAdminAuth(
  httpTransport: HttpTransport,
  initialStorage: Record<string, string> = {},
  nowMs = 1_700_000_000_000
) {
  const authModuleRef: { current?: AdminAuthModule } = {}
  const storageBacking = createMemoryStorageLike(initialStorage)
  const storage = createBrowserAdminAuthStorage(storageBacking)
  const client = createHttpClient({
    transport: httpTransport,
    getToken: () => authModuleRef.current!.getToken(),
    onUnauthorized: () => authModuleRef.current!.handleUnauthorized(),
  })
  const authModule = createAdminAuthModule({
    transport: createHttpAdminAuthTransport(client),
    storage,
    clock: { now: () => nowMs },
  })
  authModuleRef.current = authModule
  return { authModule, client, storageBacking }
}

describe('httpTransport', () => {
  it('routes login unauthenticated so 401 returns normalized error without triggering handleUnauthorized', async () => {
    const adminUser = makeUser()
    let failLogin = true
    const { transport, requests } = createStubHttpTransport(async ({ method, url }) => {
      if (method === 'POST' && url === '/auth/admin/login') {
        if (failLogin) {
          return { status: 401, data: { success: false, error: 'Invalid admin credentials' } }
        }
        return {
          status: 200,
          data: { success: true, data: { user: adminUser, token: 'jwt-fresh' } },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    const { authModule, storageBacking } = createWiredAdminAuth(transport, {
      unrelated_key: 'stay',
    })
    await authModule.initialize()

    const listener = vi.fn()
    authModule.subscribe(listener)

    const failed = await authModule.login('admin@majalisp.com', 'wrong')
    expect(failed).toEqual({
      success: false,
      error: 'Invalid admin credentials',
    })
    expect(requests[0]).toEqual({
      method: 'POST',
      url: '/auth/admin/login',
      data: { email: 'admin@majalisp.com', password: 'wrong' },
      params: undefined,
      headers: undefined,
    })
    expect(listener).not.toHaveBeenCalled()
    expect(storageBacking.snapshot()).toEqual({ unrelated_key: 'stay' })

    failLogin = false
    const succeeded = await authModule.login('admin@majalisp.com', 'correct')
    expect(succeeded).toEqual({ success: true })
    expect(authModule.getToken()).toBe('jwt-fresh')
    expect(authModule.getSnapshot()).toEqual({
      user: adminUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('sends Bearer token on GET /auth/me and clears all three keys when any protected request returns 401', async () => {
    const cachedUser = makeUser({ email: 'cached@majalisp.com' })
    const refreshedUser = makeUser({ email: 'refreshed@majalisp.com' })

    const { transport, requests } = createStubHttpTransport(async ({ method, url }) => {
      if (method === 'GET' && url === '/auth/me') {
        return { status: 200, data: { success: true, data: refreshedUser } }
      }
      if (method === 'GET' && url === '/admin/dashboard') {
        return { status: 401, data: { error: 'Token expired' } }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    const { authModule, client, storageBacking } = createWiredAdminAuth(
      transport,
      {
        auth_token: 'jwt-stored',
        user: JSON.stringify(cachedUser),
        last_token_verified: '0',
        unrelated_key: 'keep-me',
      },
      1_700_000_500_000
    )

    await authModule.initialize()

    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/auth/me',
      headers: { Authorization: 'Bearer jwt-stored' },
    })
    expect(authModule.getSnapshot()).toEqual({
      user: refreshedUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    })
    expect(storageBacking.snapshot()).toEqual({
      auth_token: 'jwt-stored',
      user: JSON.stringify(refreshedUser),
      last_token_verified: '1700000500000',
      unrelated_key: 'keep-me',
    })

    const listener = vi.fn()
    authModule.subscribe(listener)

    await expect(
      client.requestObject({
        method: 'GET',
        url: '/admin/dashboard',
        authenticated: true,
        fallbackMessage: 'Failed to load dashboard',
      })
    ).rejects.toMatchObject({
      status: 401,
      message: 'Token expired',
    })

    expect(requests[1]).toMatchObject({
      method: 'GET',
      url: '/admin/dashboard',
      headers: { Authorization: 'Bearer jwt-stored' },
    })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(authModule.getToken()).toBeNull()
    expect(authModule.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    })
    expect(storageBacking.snapshot()).toEqual({
      unrelated_key: 'keep-me',
    })
  })

  it('triggers reactive 401 cleanup when GET /auth/me itself returns 401 during initialize', async () => {
    const cachedUser = makeUser()
    const { transport } = createStubHttpTransport(async () => ({
      status: 401,
      data: { error: 'Token revoked' },
    }))

    const { authModule, storageBacking } = createWiredAdminAuth(transport, {
      auth_token: 'jwt-revoked',
      user: JSON.stringify(cachedUser),
      last_token_verified: '0',
    })

    const listener = vi.fn()
    authModule.subscribe(listener)

    await authModule.initialize()

    expect(authModule.getToken()).toBeNull()
    expect(authModule.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    })
    expect(storageBacking.snapshot()).toEqual({})
    expect(listener).toHaveBeenCalled()
  })
})
