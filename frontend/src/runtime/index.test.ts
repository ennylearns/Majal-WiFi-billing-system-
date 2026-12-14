import { describe, expect, it } from 'vitest'
import type {
  AdminAuthStorage,
  AdminAuthStorageRecord,
  AdminAuthStorageWriteInput,
} from '../modules/admin-auth'
import type { HttpTransportRequest, HttpTransportResponse } from '../modules/http'
import { createRuntime } from './index'

function createFakeStorage(
  initial: Partial<AdminAuthStorageRecord> = {}
): AdminAuthStorage {
  let current: AdminAuthStorageRecord = {
    token: initial.token ?? null,
    userJson: initial.userJson ?? null,
    lastVerifiedRaw: initial.lastVerifiedRaw ?? null,
  }

  return {
    read() {
      return { ...current }
    },
    write(record: AdminAuthStorageWriteInput) {
      current = {
        token: record.token,
        userJson: record.userJson,
        lastVerifiedRaw: record.lastVerifiedRaw,
      }
    },
    clear() {
      current = {
        token: null,
        userJson: null,
        lastVerifiedRaw: null,
      }
    },
  }
}

describe('createRuntime', () => {
  it('wires httpClient, adminAuth, and adminEndpoints so login authenticates requests and 401 clears session', async () => {
    const requests: HttpTransportRequest[] = []
    let dashboardCalls = 0

    const runtime = createRuntime({
      storage: createFakeStorage(),
      clock: { now: () => 1_700_000_000_000 },
      transport: async (request: HttpTransportRequest): Promise<HttpTransportResponse> => {
        requests.push(request)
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
      },
    })

    expect(runtime.httpClient).toBeDefined()
    expect(runtime.adminAuth.getToken()).toBeNull()

    const loginOutcome = await runtime.adminAuth.login('admin@majalisp.com', 'secret123')
    expect(loginOutcome).toEqual({ success: true })
    expect(runtime.adminAuth.getToken()).toBe('runtime-jwt')
    expect(runtime.adminAuth.getSnapshot().isAdmin).toBe(true)

    const stats = await runtime.adminEndpoints.getDashboardStats()
    expect(stats.totalRevenue).toBe(1000)
    expect(requests[1]?.headers?.Authorization).toBe('Bearer runtime-jwt')

    await expect(runtime.adminEndpoints.getDashboardStats()).rejects.toMatchObject({
      status: 401,
      message: 'Token expired',
    })
    expect(runtime.adminAuth.getToken()).toBeNull()
    expect(runtime.adminAuth.getSnapshot().isAuthenticated).toBe(false)
    expect(runtime.adminAuth.getSnapshot().isAdmin).toBe(false)
  })
})
