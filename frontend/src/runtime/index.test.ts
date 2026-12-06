import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HttpTransportRequest, HttpTransportResponse } from '../modules/http'

const transportRequests: HttpTransportRequest[] = []
let transportHandler: (request: HttpTransportRequest) => Promise<HttpTransportResponse> | HttpTransportResponse

vi.mock('../modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/http')>()
  return {
    ...actual,
    createAxiosTransport: vi.fn(() => async (request: HttpTransportRequest) => {
      transportRequests.push(request)
      return transportHandler(request)
    }),
  }
})

import { adminAuth, adminEndpoints, httpClient } from './index'

describe('runtime wiring', () => {
  beforeEach(() => {
    transportRequests.length = 0
    adminAuth.logout()
  })

  it('connects httpClient, adminAuth, and adminEndpoints via lazy closures', async () => {
    let dashboardCalls = 0
    transportHandler = async (request) => {
      if (request.method === 'POST' && request.url === '/auth/admin/login') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              token: 'runtime-jwt',
              user: {
                id: 'admin-1',
                phone: '0712345678',
                email: 'admin@majalisp.com',
                firstName: 'Admin',
                lastName: 'User',
                role: 'ADMIN',
                isActive: true,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            },
          },
        }
      }
      if (request.method === 'GET' && request.url === '/admin/dashboard') {
        dashboardCalls += 1
        if (dashboardCalls === 1) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                totalUsers: 10,
                activeUsers: 5,
                activeSessions: 2,
                totalSessions: 20,
                totalRevenue: 1000,
                todayRevenue: 100,
              },
            },
          }
        }
        return {
          status: 401,
          data: { success: false, error: 'Token expired' },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    }

    expect(httpClient).toBeDefined()
    expect(adminAuth.getToken()).toBeNull()

    const loginOutcome = await adminAuth.login('admin@majalisp.com', 'secret123')
    expect(loginOutcome).toEqual({ success: true })
    expect(adminAuth.getToken()).toBe('runtime-jwt')
    expect(adminAuth.getSnapshot().isAdmin).toBe(true)

    const stats = await adminEndpoints.getDashboardStats()
    expect(stats.totalRevenue).toBe(1000)
    expect(transportRequests[1]?.headers?.Authorization).toBe('Bearer runtime-jwt')

    await expect(adminEndpoints.getDashboardStats()).rejects.toMatchObject({
      status: 401,
      message: 'Token expired',
    })
    expect(adminAuth.getToken()).toBeNull()
    expect(adminAuth.getSnapshot().isAuthenticated).toBe(false)
    expect(adminAuth.getSnapshot().isAdmin).toBe(false)
  })
})
