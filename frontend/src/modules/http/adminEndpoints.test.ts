import { describe, expect, it } from 'vitest'
import { createAdminEndpoints } from './adminEndpoints'
import { createHttpClient } from './httpClient'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from './types'

function createStubTransport(
  responder: (request: HttpTransportRequest) => Promise<HttpTransportResponse> | HttpTransportResponse
): HttpTransport {
  return async (request) => responder(request)
}

const sampleUser = {
  id: 'user-1',
  phone: '+254712345678',
  email: 'admin@majalisp.com',
  role: 'ADMIN' as const,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
}

describe('adminEndpoints', () => {
  it('normalizes terminateUserSessions count and fallback message', async () => {
    let call = 0
    const client = createHttpClient({
      transport: createStubTransport(async () => {
        call += 1
        if (call === 1) {
          return {
            status: 200,
            data: {
              success: true,
              terminatedCount: 3,
              message: '3 active session(s) terminated successfully',
            },
          }
        }
        return { status: 200, data: { success: true } }
      }),
      getToken: () => 'admin-token',
    })
    const endpoints = createAdminEndpoints(client)

    await expect(endpoints.terminateUserSessions('user-1')).resolves.toEqual({
      terminatedCount: 3,
      message: '3 active session(s) terminated successfully',
    })
    await expect(endpoints.terminateUserSessions('user-1')).resolves.toEqual({
      terminatedCount: 0,
      message: '0 active session(s) terminated',
    })
  })

  it('normalizes toggleUserActive status from top-level flag or nested user and generates fallback message', async () => {
    let call = 0
    const client = createHttpClient({
      transport: createStubTransport(async () => {
        call += 1
        if (call === 1) {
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
        return {
          status: 200,
          data: {
            success: true,
            data: { ...sampleUser, isActive: true },
          },
        }
      }),
      getToken: () => 'admin-token',
    })
    const endpoints = createAdminEndpoints(client)

    await expect(endpoints.toggleUserActive('user-1')).resolves.toEqual({
      isActive: false,
      user: { ...sampleUser, isActive: false },
      message: 'User deactivated successfully',
    })
    await expect(endpoints.toggleUserActive('user-1')).resolves.toEqual({
      isActive: true,
      user: { ...sampleUser, isActive: true },
      message: 'User activated successfully',
    })
  })

  it('extracts action messages and falls back to defaults for deletePlan and terminateSession', async () => {
    let call = 0
    const client = createHttpClient({
      transport: createStubTransport(async () => {
        call += 1
        if (call === 1) {
          return { status: 200, data: { success: true, message: 'Plan deactivated successfully' } }
        }
        if (call === 2) {
          return { status: 200, data: { success: true } }
        }
        if (call === 3) {
          return { status: 200, data: { success: true, message: 'Disconnected by admin' } }
        }
        return { status: 200, data: { success: true } }
      }),
      getToken: () => 'admin-token',
    })
    const endpoints = createAdminEndpoints(client)

    await expect(endpoints.deletePlan('plan-1')).resolves.toEqual({
      message: 'Plan deactivated successfully',
    })
    await expect(endpoints.deletePlan('plan-1')).resolves.toEqual({
      message: 'Plan deleted successfully',
    })
    await expect(endpoints.terminateSession('sess-1')).resolves.toEqual({
      message: 'Disconnected by admin',
    })
    await expect(endpoints.terminateSession('sess-1')).resolves.toEqual({
      message: 'Session terminated successfully',
    })
  })
})
