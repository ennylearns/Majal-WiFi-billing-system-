import { describe, expect, it, vi } from 'vitest'
import {
  AUTH_STORAGE_KEYS,
  createBrowserTokenProvider,
  createBrowserUnauthorizedHandler,
  type StorageLike,
} from './browserAdapters'

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  snapshot: () => Record<string, string>
} {
  const store = new Map<string, string>(Object.entries(initial))
  return {
    getItem(key) {
      return store.get(key) ?? null
    },
    removeItem(key) {
      store.delete(key)
    },
    snapshot() {
      return Object.fromEntries(store.entries())
    },
  }
}

describe('browserAdapters', () => {
  it('defines AUTH_STORAGE_KEYS covering auth_token, user, and last_token_verified', () => {
    expect(AUTH_STORAGE_KEYS).toEqual(['auth_token', 'user', 'last_token_verified'])
  })

  it('reads auth_token from injected storage without touching browser globals', () => {
    const emptyStorage = createMemoryStorage()
    const populatedStorage = createMemoryStorage({ auth_token: 'tok-123' })

    expect(createBrowserTokenProvider(emptyStorage)()).toBeNull()
    expect(createBrowserTokenProvider(populatedStorage)()).toBe('tok-123')
  })

  it('clears all three auth storage keys and redirects to /admin/login on unauthorized', () => {
    const storage = createMemoryStorage({
      auth_token: 'tok-123',
      user: '{"id":"admin-1"}',
      last_token_verified: '1700000000000',
      unrelated_pref: 'keep-me',
    })
    const redirect = vi.fn()

    const handleUnauthorized = createBrowserUnauthorizedHandler({
      storage,
      redirect,
    })

    handleUnauthorized()

    expect(storage.snapshot()).toEqual({ unrelated_pref: 'keep-me' })
    expect(redirect).toHaveBeenCalledTimes(1)
    expect(redirect).toHaveBeenCalledWith('/admin/login')
  })
})
