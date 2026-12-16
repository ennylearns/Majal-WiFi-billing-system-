import { describe, expect, it } from 'vitest'
import { createHttpClient } from '../http'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from '../http'
import { createHttpRouterFleetTransport } from './httpTransport'
import type { Router } from '../../types'

const sampleRouters: Router[] = [
  {
    id: 'router-1',
    name: 'Nairobi Main',
    location: 'HQ Server Room',
    host: '10.250.0.2',
    port: 8728,
    username: 'router_api_1',
    isActive: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
]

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

describe('httpTransport', () => {
  it('maps deleteRouter responses to deleted or deactivated outcomes and surfaces HttpErrors', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return { status: 200, data: { success: true, message: 'Router deleted successfully' } }
      }
      if (call === 2) {
        return {
          status: 200,
          data: {
            success: true,
            message: 'Router DEACTIVATED successfully',
            data: { ...sampleRouters[0], isActive: false },
          },
        }
      }
      if (call === 3) {
        return {
          status: 200,
          data: {
            success: true,
            data: { ...sampleRouters[0], isActive: false },
          },
        }
      }
      if (call === 4) {
        return { status: 200, data: { success: false, error: 'Router not found' } }
      }
      return { status: 500, data: { error: 'Delete failed' } }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpRouterFleetTransport(client)

    await expect(transport.deleteRouter('router-1')).resolves.toBe('deleted')
    expect(requests[0]).toMatchObject({
      method: 'DELETE',
      url: '/admin/routers/router-1',
      headers: { Authorization: 'Bearer admin-jwt' },
    })
    await expect(transport.deleteRouter('router-2')).resolves.toBe('deactivated')
    await expect(transport.deleteRouter('router-3')).resolves.toBe('deactivated')
    await expect(transport.deleteRouter('missing')).rejects.toMatchObject({
      status: 200,
      message: 'Router not found',
    })
    await expect(transport.deleteRouter('err')).rejects.toMatchObject({
      status: 500,
      message: 'Delete failed',
    })
  })

  it('normalizes checkRouterReadiness raw HTTP 200 responses and catches HttpError into unreachable', async () => {
    const fullChecks = {
      tunnel: { passed: true, detail: 'WireGuard tunnel active' },
      api: {
        passed: true,
        detail: 'Connected to hAP ax^2 (RouterOS 7.16.2 (stable))',
        boardModel: 'hAP ax^2',
        routerOsVersion: '7.16.2 (stable)',
      },
      hotspot: { passed: true, detail: 'majal-hotspot active on bridge-majal-hotspot' },
      redirect: { passed: true, detail: 'Walled garden allows portal.majal.test' },
      loginPage: { passed: true, detail: 'login.html matches' },
    }
    const partialChecks = {
      ...fullChecks,
      hotspot: { passed: false, detail: 'Hotspot server majal-hotspot not found' },
    }

    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      switch (call) {
        case 1:
          return {
            status: 200,
            data: {
              success: true,
              ready: true,
              status: 'online',
              boardModel: 'hAP ax^2',
              routerOsVersion: '7.16.2 (stable)',
              message: 'All 5 router readiness checks passed',
              checks: fullChecks,
            },
          }
        case 2:
          return {
            status: 200,
            data: {
              success: false,
              ready: false,
              status: 'unconfigured',
              boardModel: 'hAP ax^2',
              routerOsVersion: '7.16.2 (stable)',
              error: 'Hotspot server majal-hotspot not found',
              checks: partialChecks,
            },
          }
        case 3:
          return {
            status: 200,
            data: {
              success: false,
              ready: false,
              status: 'tunnel_offline',
              error: 'WireGuard tunnel offline (no recent handshake from router)',
            },
          }
        case 4:
          return {
            status: 200,
            data: {
              success: false,
              ready: false,
              status: 'auth_failed',
              error: 'Invalid credentials',
            },
          }
        case 5:
          return {
            status: 200,
            data: {
              success: false,
              ready: false,
              status: 'unreachable',
              error: 'Timed out',
            },
          }
        case 6:
          return {
            status: 500,
            data: { error: 'Failed to check router readiness' },
          }
        default:
          throw new Error('Network Error')
      }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpRouterFleetTransport(client)

    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'online',
      message: 'All 5 router readiness checks passed',
      ready: true,
      boardModel: 'hAP ax^2',
      routerOsVersion: '7.16.2 (stable)',
      checks: fullChecks,
    })
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/admin/routers/router-1/readiness',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'unconfigured',
      message: 'Hotspot server majal-hotspot not found',
      ready: false,
      boardModel: 'hAP ax^2',
      routerOsVersion: '7.16.2 (stable)',
      checks: partialChecks,
    })
    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'tunnel_offline',
      message: 'WireGuard tunnel offline (no recent handshake from router)',
      ready: false,
      boardModel: null,
      routerOsVersion: null,
    })
    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'auth_failed',
      message: 'Invalid credentials',
      ready: false,
      boardModel: null,
      routerOsVersion: null,
    })
    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'unreachable',
      message: 'Timed out',
      ready: false,
      boardModel: null,
      routerOsVersion: null,
    })
    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'unreachable',
      message: 'Failed to check router readiness',
      ready: false,
    })
    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'unreachable',
      message: 'Network Error',
      ready: false,
    })
  })

  it('normalizes provision script envelopes and rejects cleanly on failure or empty script', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      switch (call) {
        case 1:
          return {
            status: 200,
            data: {
              success: true,
              script: '/interface wireguard add name=wg-majal',
              oneLiner: '/tool fetch url="https://api.majal.test/top.rsc"',
            },
          }
        case 2:
          return {
            status: 200,
            data: {
              success: true,
              data: {
                script: '/ip address add address=10.250.0.2/24 interface=wg-majal',
                oneLiner: '/tool fetch url="https://api.majal.test/nested.rsc"',
              },
            },
          }
        case 3:
          return {
            status: 200,
            data: {
              success: true,
              script: '/system identity set name=majal',
            },
          }
        case 4:
          return {
            status: 200,
            data: {
              success: false,
              error: 'Provisioning disabled',
            },
          }
        case 5:
          return {
            status: 200,
            data: {
              success: true,
              script: '   ',
            },
          }
        default:
          return { status: 404, data: { error: 'Router not found' } }
      }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpRouterFleetTransport(client)

    await expect(transport.getProvisionScript('router-1')).resolves.toEqual({
      script: '/interface wireguard add name=wg-majal',
      oneLiner: '/tool fetch url="https://api.majal.test/top.rsc"',
    })
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/admin/routers/router-1/provision-script',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getProvisionScript('router-2')).resolves.toEqual({
      script: '/ip address add address=10.250.0.2/24 interface=wg-majal',
      oneLiner: '/tool fetch url="https://api.majal.test/nested.rsc"',
    })
    await expect(transport.getProvisionScript('router-3')).resolves.toEqual({
      script: '/system identity set name=majal',
      oneLiner: '',
    })
    await expect(transport.getProvisionScript('router-4')).rejects.toMatchObject({
      status: 200,
      message: 'Provisioning disabled',
    })
    await expect(transport.getProvisionScript('router-5')).rejects.toThrow(
      'Empty script returned from server'
    )
    await expect(transport.getProvisionScript('router-6')).rejects.toMatchObject({
      status: 404,
      message: 'Router not found',
    })
  })
})
