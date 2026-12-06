import { describe, expect, it, vi } from 'vitest'
import { createHttpClient, HttpError } from '../http'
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
  it('unwraps routers from GET /admin/routers with Bearer auth and surfaces HttpError', async () => {
    const onUnauthorized = vi.fn()
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return { status: 200, data: { success: true, data: sampleRouters } }
      }
      if (call === 2) {
        return { status: 200, data: { success: false, error: 'Failed to fetch fleet' } }
      }
      return { status: 401, data: { error: 'Unauthorized' } }
    })

    const client = createHttpClient({
      transport: stub,
      getToken: () => 'admin-jwt',
      onUnauthorized,
    })
    const transport = createHttpRouterFleetTransport(client)

    await expect(transport.getRouters()).resolves.toEqual(sampleRouters)
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/admin/routers',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getRouters()).rejects.toThrow('Failed to fetch fleet')
    await expect(transport.getRouters()).rejects.toMatchObject({
      status: 401,
      message: 'Unauthorized',
    })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('unwraps created and updated routers and surfaces validation, envelope, or network HttpErrors', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async ({ method, url }) => {
      call += 1
      if (method === 'POST' && url === '/admin/routers' && call === 1) {
        return { status: 201, data: { success: true, data: sampleRouters[0] } }
      }
      if (method === 'PUT' && url === '/admin/routers/router-1' && call === 2) {
        return { status: 200, data: { success: true, data: sampleRouters[0] } }
      }
      if (call === 3) {
        return { status: 200, data: { success: false, error: 'Duplicate router name' } }
      }
      if (call === 4) {
        return {
          status: 400,
          data: { success: false, errors: [{ msg: 'Location is required', param: 'location' }] },
        }
      }
      if (call === 5) {
        return { status: 200, data: { success: true } }
      }
      throw new Error('Network down')
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpRouterFleetTransport(client)

    await expect(
      transport.createRouter({ name: 'Kisumu Hub', location: 'Kisumu CBD', isActive: true })
    ).resolves.toEqual(sampleRouters[0])
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/admin/routers',
      data: { name: 'Kisumu Hub', location: 'Kisumu CBD', isActive: true },
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(
      transport.updateRouter('router-1', { name: 'Nairobi Updated', port: 8729 })
    ).resolves.toEqual(sampleRouters[0])
    expect(requests[1]).toMatchObject({
      method: 'PUT',
      url: '/admin/routers/router-1',
      data: { name: 'Nairobi Updated', port: 8729 },
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(
      transport.createRouter({ name: 'Dup', location: 'Loc' })
    ).rejects.toThrow('Duplicate router name')
    await expect(
      transport.createRouter({ name: 'Bad', location: '' })
    ).rejects.toBeInstanceOf(HttpError)
    await expect(transport.updateRouter('router-1', { name: 'X' })).rejects.toThrow(
      'Failed to update router'
    )
    await expect(transport.updateRouter('router-1', { name: 'X' })).rejects.toThrow('Network down')
  })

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

  it('unwraps getRouterInterfaces and configureHotspot responses and surfaces HttpErrors', async () => {
    const sampleInterfaces = [
      { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
      { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
    ]
    const configuredRouter: Router = {
      ...sampleRouters[0],
      hotspotPorts: ['ether2'],
      antiShare: true,
      configuredAt: '2026-12-05T12:00:00.000Z',
    }

    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return { status: 200, data: { success: true, data: sampleInterfaces } }
      }
      if (call === 2) {
        return { status: 502, data: { error: 'Router unreachable' } }
      }
      if (call === 3) {
        return { status: 200, data: { success: true, data: configuredRouter } }
      }
      return { status: 400, data: { error: 'Cannot configure WAN port' } }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpRouterFleetTransport(client)

    await expect(transport.getRouterInterfaces('router-1')).resolves.toEqual(sampleInterfaces)
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/admin/routers/router-1/interfaces',
      headers: { Authorization: 'Bearer admin-jwt' },
    })
    await expect(transport.getRouterInterfaces('router-1')).rejects.toThrow('Router unreachable')

    await expect(
      transport.configureHotspot('router-1', { ports: ['ether2'], antiShare: true })
    ).resolves.toEqual(configuredRouter)
    expect(requests[2]).toMatchObject({
      method: 'POST',
      url: '/admin/routers/router-1/configure-hotspot',
      data: { ports: ['ether2'], antiShare: true },
      headers: { Authorization: 'Bearer admin-jwt' },
    })
    await expect(
      transport.configureHotspot('router-1', { ports: ['ether1'], antiShare: false })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Cannot configure WAN port',
    })
  })
})
