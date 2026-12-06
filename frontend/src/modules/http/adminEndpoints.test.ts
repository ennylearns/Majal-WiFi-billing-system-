import { describe, expect, it, vi } from 'vitest'
import { createAdminEndpoints } from './adminEndpoints'
import { createHttpClient } from './httpClient'
import { HttpError } from './httpError'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from './types'

function createStubTransport(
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

const sampleUser = {
  id: 'user-1',
  phone: '+254712345678',
  email: 'admin@majalisp.com',
  firstName: 'Admin',
  lastName: 'User',
  role: 'ADMIN' as const,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const samplePlan = {
  id: 'plan-1',
  name: 'Daily Pass',
  price: 100,
  duration: 24,
  dataLimit: '10GB',
  speedLimit: '10Mbps',
  isActive: true,
  routerId: 'router-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('adminEndpoints', () => {
  it('routes admin login without auth or 401 redirect while enforcing auth on getProfile', async () => {
    const onUnauthorized = vi.fn()
    const { transport, requests } = createStubTransport(async ({ method, url, data }) => {
      if (method === 'POST' && url === '/auth/admin/login') {
        const body = data as { email: string; password: string }
        if (body.password === 'wrong') {
          return { status: 401, data: { success: false, error: 'Invalid credentials' } }
        }
        return { status: 200, data: { success: true, data: { user: sampleUser, token: 'tok-admin' } } }
      }
      if (method === 'GET' && url === '/auth/me') {
        return { status: 200, data: { success: true, data: sampleUser } }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    const client = createHttpClient({
      transport,
      getToken: () => 'stored-jwt',
      onUnauthorized,
    })
    const endpoints = createAdminEndpoints(client)

    await expect(
      endpoints.login({ email: 'admin@majalisp.com', password: 'wrong' })
    ).rejects.toMatchObject({
      status: 401,
      message: 'Invalid credentials',
    })
    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(requests[0].headers).toBeUndefined()

    await expect(
      endpoints.login({ email: 'admin@majalisp.com', password: 'secret' })
    ).resolves.toEqual({ user: sampleUser, token: 'tok-admin' })

    await expect(endpoints.getProfile()).resolves.toEqual(sampleUser)
    expect(requests[2].headers).toEqual({ Authorization: 'Bearer stored-jwt' })
  })

  it('handles dashboard, paginated views, plans CRUD, and exact backend response shapes for action and health routes', async () => {
    const { transport, requests } = createStubTransport(async ({ method, url }) => {
      if (method === 'GET' && url === '/admin/dashboard') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              totalUsers: 10,
              activeUsers: 8,
              totalRevenue: 5000,
              todayRevenue: 500,
              activeSessions: 2,
              totalSessions: 20,
            },
          },
        }
      }
      if (method === 'GET' && url === '/admin/users') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              users: [sampleUser],
              pagination: { page: 1, limit: 10, total: 1, pages: 1 },
            },
          },
        }
      }
      if (method === 'GET' && url === '/admin/users/user-1/sessions') {
        return { status: 200, data: { success: true, data: [] } }
      }
      if (method === 'POST' && url === '/admin/users/user-1/terminate-sessions') {
        return {
          status: 200,
          data: {
            success: true,
            terminatedCount: 3,
            message: '3 active session(s) terminated successfully',
          },
        }
      }
      if (method === 'POST' && url === '/admin/users/user-1/toggle-active') {
        return {
          status: 200,
          data: {
            success: true,
            isActive: false,
            data: { ...sampleUser, isActive: false },
            message: 'User deactivated successfully',
          },
        }
      }
      if (method === 'GET' && url === '/admin/users/user-1/mac-bindings') {
        return {
          status: 200,
          data: {
            success: true,
            data: [{ macAddress: 'AA:BB:CC:DD:EE:FF', lastSeen: '2026-01-01T00:00:00.000Z' }],
          },
        }
      }
      if (method === 'GET' && url === '/admin/plans') {
        return { status: 200, data: { success: true, data: [samplePlan] } }
      }
      if (method === 'POST' && url === '/admin/plans') {
        return { status: 201, data: { success: true, data: samplePlan } }
      }
      if (method === 'PUT' && url === '/admin/plans/plan-1') {
        return {
          status: 400,
          data: { success: false, errors: [{ msg: 'Router ID cannot be empty' }] },
        }
      }
      if (method === 'DELETE' && url === '/admin/plans/plan-1') {
        return {
          status: 200,
          data: { success: true, message: 'Plan deactivated successfully' },
        }
      }
      if (method === 'GET' && url === '/admin/sessions') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              sessions: [],
              pagination: { page: 1, limit: 10, total: 0, pages: 0 },
            },
          },
        }
      }
      if (method === 'POST' && url === '/admin/sessions/sess-1/terminate') {
        return {
          status: 200,
          data: { success: true, message: 'Session terminated successfully' },
        }
      }
      if (method === 'GET' && url === '/admin/payments') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              payments: [],
              pagination: { page: 1, limit: 10, total: 0, pages: 0 },
              totals: { revenue: 15000, count: 25, pending: 3, failed: 2 },
            },
            totals: { revenue: 15000, count: 25, pending: 3, failed: 2 },
          },
        }
      }
      if (method === 'GET' && url === '/admin/routers') {
        return { status: 200, data: { success: true, data: [] } }
      }
      if (method === 'GET' && url === '/admin/health') {
        return {
          status: 200,
          data: {
            postgres: { status: 'ok', message: 'Connected' },
            bachs: { status: 'ok', message: 'Configured' },
            wireguard: { status: 'ok', message: 'Interface active' },
          },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    const client = createHttpClient({
      transport,
      getToken: () => 'admin-token',
    })
    const endpoints = createAdminEndpoints(client)

    await expect(endpoints.getDashboardStats()).resolves.toMatchObject({
      totalUsers: 10,
      totalRevenue: 5000,
    })

    await expect(endpoints.getUsers({ page: 1, limit: 10, search: 'admin' })).resolves.toEqual({
      items: [sampleUser],
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    })
    expect(requests[1].params).toEqual({ page: 1, limit: 10, search: 'admin' })

    await expect(endpoints.getUserSessions('user-1')).resolves.toEqual([])
    await expect(endpoints.terminateUserSessions('user-1')).resolves.toEqual({
      terminatedCount: 3,
      message: '3 active session(s) terminated successfully',
    })
    await expect(endpoints.toggleUserActive('user-1')).resolves.toEqual({
      isActive: false,
      user: { ...sampleUser, isActive: false },
      message: 'User deactivated successfully',
    })
    await expect(endpoints.getUserMacBindings('user-1')).resolves.toEqual([
      { macAddress: 'AA:BB:CC:DD:EE:FF', lastSeen: '2026-01-01T00:00:00.000Z' },
    ])

    await expect(endpoints.getPlans()).resolves.toEqual([samplePlan])
    await expect(
      endpoints.createPlan({
        name: 'Daily Pass',
        price: 100,
        duration: 24,
        dataLimit: '10GB',
        speedLimit: '10Mbps',
        routerId: 'router-1',
      })
    ).resolves.toEqual(samplePlan)

    await expect(endpoints.updatePlan('plan-1', { routerId: '' })).rejects.toBeInstanceOf(HttpError)
    await expect(endpoints.deletePlan('plan-1')).resolves.toEqual({
      message: 'Plan deactivated successfully',
    })

    await expect(endpoints.getSessions({ page: 1, limit: 10 })).resolves.toEqual({
      items: [],
      pagination: { page: 1, limit: 10, total: 0, pages: 0 },
    })
    await expect(endpoints.terminateSession('sess-1')).resolves.toEqual({
      message: 'Session terminated successfully',
    })
    await expect(endpoints.getPayments({ page: 1, limit: 10 })).resolves.toEqual({
      items: [],
      pagination: { page: 1, limit: 10, total: 0, pages: 0 },
      totals: { revenue: 15000, count: 25, pending: 3, failed: 2 },
    })
    await expect(endpoints.getRouters()).resolves.toEqual([])
    await expect(endpoints.getHealth()).resolves.toEqual({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })

    expect('updateProfile' in endpoints).toBe(false)
    expect('testRouterConnection' in endpoints).toBe(false)
    expect('getRouterStatus' in endpoints).toBe(false)
    expect('fulfillPayment' in endpoints).toBe(false)
  })
})
