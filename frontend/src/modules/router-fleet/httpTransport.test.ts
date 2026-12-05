import { describe, expect, it, vi } from 'vitest'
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

function createMockApi(
  overrides?: Partial<Parameters<typeof createHttpRouterFleetTransport>[0]>
) {
  return {
    getRouters: vi.fn().mockResolvedValue({ success: true, data: sampleRouters }),
    createRouter: vi.fn().mockResolvedValue({ success: true, data: sampleRouters[0] }),
    updateRouter: vi.fn().mockResolvedValue({ success: true, data: sampleRouters[0] }),
    deleteRouter: vi.fn().mockResolvedValue({ success: true, message: 'Router deleted successfully' }),
    testRouterConnection: vi.fn().mockResolvedValue({
      success: true,
      status: 'online',
      message: 'Router connected successfully',
    }),
    checkRouterReadiness: vi.fn().mockResolvedValue({
      success: true,
      ready: true,
      status: 'online',
      boardModel: 'RB750Gr3',
      routerOsVersion: '7.16.2 (stable)',
      message: 'All 5 router readiness checks passed',
      checks: {
        tunnel: { passed: true, detail: 'WireGuard tunnel active' },
        api: {
          passed: true,
          detail: 'Connected to RB750Gr3 (RouterOS 7.16.2 (stable))',
          boardModel: 'RB750Gr3',
          routerOsVersion: '7.16.2 (stable)',
        },
        hotspot: { passed: true, detail: 'majal-hotspot active on bridge-majal-hotspot (ether2)' },
        redirect: { passed: true, detail: 'Walled garden configured' },
        loginPage: { passed: true, detail: 'login.html matches' },
      },
    }),
    getProvisionScript: vi.fn().mockResolvedValue({
      success: true,
      script: '/interface wireguard add name=wg-majal',
      oneLiner: '/tool fetch url="https://api.majal.test/p.rsc"',
    }),
    getRouterInterfaces: vi.fn().mockResolvedValue({
      success: true,
      data: [],
    }),
    configureHotspot: vi.fn().mockResolvedValue({
      success: true,
      data: sampleRouters[0],
    }),
    ...overrides,
  }
}

describe('httpTransport', () => {
  it('unwraps routers from ApiResponse envelopes and normalizes errors', async () => {
    const api = createMockApi()
    const transport = createHttpRouterFleetTransport(api)

    await expect(transport.getRouters()).resolves.toEqual(sampleRouters)

    const failingApi = createMockApi({
      getRouters: vi
        .fn()
        .mockResolvedValueOnce({ success: false, error: 'Failed to fetch fleet' })
        .mockRejectedValueOnce({ response: { data: { error: 'Unauthorized' } } }),
    })
    const failingTransport = createHttpRouterFleetTransport(failingApi)

    await expect(failingTransport.getRouters()).rejects.toThrow('Failed to fetch fleet')
    await expect(failingTransport.getRouters()).rejects.toThrow('Unauthorized')
  })

  it('unwraps created and updated routers and normalizes validation or envelope errors', async () => {
    const api = createMockApi()
    const transport = createHttpRouterFleetTransport(api)

    await expect(
      transport.createRouter({ name: 'Kisumu Hub', location: 'Kisumu CBD', isActive: true })
    ).resolves.toEqual(sampleRouters[0])
    expect(api.createRouter).toHaveBeenCalledWith({
      name: 'Kisumu Hub',
      location: 'Kisumu CBD',
      isActive: true,
    })

    await expect(
      transport.updateRouter('router-1', { name: 'Nairobi Updated', port: 8729 })
    ).resolves.toEqual(sampleRouters[0])
    expect(api.updateRouter).toHaveBeenCalledWith('router-1', {
      name: 'Nairobi Updated',
      port: 8729,
    })

    const failingApi = createMockApi({
      createRouter: vi
        .fn()
        .mockResolvedValueOnce({ success: false, error: 'Duplicate router name' })
        .mockRejectedValueOnce({
          response: { data: { errors: [{ msg: 'Location is required' }] } },
        }),
      updateRouter: vi
        .fn()
        .mockResolvedValueOnce({ success: true })
        .mockRejectedValueOnce(new Error('Network down')),
    })
    const failingTransport = createHttpRouterFleetTransport(failingApi)

    await expect(
      failingTransport.createRouter({ name: 'Dup', location: 'Loc' })
    ).rejects.toThrow('Duplicate router name')
    await expect(
      failingTransport.createRouter({ name: 'Bad', location: '' })
    ).rejects.toThrow('Location is required')
    await expect(failingTransport.updateRouter('router-1', { name: 'X' })).rejects.toThrow(
      'Failed to update router'
    )
    await expect(failingTransport.updateRouter('router-1', { name: 'X' })).rejects.toThrow(
      'Network down'
    )
  })

  it('maps deleteRouter responses to deleted or deactivated outcomes and normalizes errors', async () => {
    const api = createMockApi({
      deleteRouter: vi
        .fn()
        .mockResolvedValueOnce({ success: true, message: 'Router deleted successfully' })
        .mockResolvedValueOnce({
          success: true,
          message: 'Router DEACTIVATED successfully',
          data: { ...sampleRouters[0], isActive: false },
        })
        .mockResolvedValueOnce({
          success: true,
          data: { ...sampleRouters[0], isActive: false },
        })
        .mockResolvedValueOnce({ success: false, error: 'Router not found' })
        .mockRejectedValueOnce({ response: { data: { error: 'Delete failed' } } }),
    })
    const transport = createHttpRouterFleetTransport(api)

    await expect(transport.deleteRouter('router-1')).resolves.toBe('deleted')
    await expect(transport.deleteRouter('router-2')).resolves.toBe('deactivated')
    await expect(transport.deleteRouter('router-3')).resolves.toBe('deactivated')
    await expect(transport.deleteRouter('missing')).rejects.toThrow('Router not found')
    await expect(transport.deleteRouter('err')).rejects.toThrow('Delete failed')
  })

  it('normalizes checkRouterReadiness responses with 5 checks, boardModel, routerOsVersion, and unexpected errors into TunnelDiagnosticResult', async () => {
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

    const api = createMockApi({
      checkRouterReadiness: vi
        .fn()
        .mockResolvedValueOnce({
          success: true,
          ready: true,
          status: 'online',
          boardModel: 'hAP ax^2',
          routerOsVersion: '7.16.2 (stable)',
          message: 'All 5 router readiness checks passed',
          checks: fullChecks,
        })
        .mockResolvedValueOnce({
          success: false,
          ready: false,
          status: 'unconfigured',
          boardModel: 'hAP ax^2',
          routerOsVersion: '7.16.2 (stable)',
          error: 'Hotspot server majal-hotspot not found',
          checks: partialChecks,
        })
        .mockResolvedValueOnce({
          success: false,
          ready: false,
          status: 'tunnel_offline',
          error: 'WireGuard tunnel offline (no recent handshake from router)',
        })
        .mockResolvedValueOnce({
          success: false,
          ready: false,
          status: 'auth_failed',
          error: 'Invalid credentials',
        })
        .mockResolvedValueOnce({
          success: false,
          ready: false,
          status: 'unreachable',
          error: 'Timed out',
        })
        .mockRejectedValueOnce({
          response: { data: { error: 'Failed to check router readiness' } },
        })
        .mockRejectedValueOnce(new Error('Network Error')),
    })
    const transport = createHttpRouterFleetTransport(api)

    await expect(transport.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'online',
      message: 'All 5 router readiness checks passed',
      ready: true,
      boardModel: 'hAP ax^2',
      routerOsVersion: '7.16.2 (stable)',
      checks: fullChecks,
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
    const api = createMockApi({
      getProvisionScript: vi
        .fn()
        .mockResolvedValueOnce({
          success: true,
          script: '/interface wireguard add name=wg-majal',
          oneLiner: '/tool fetch url="https://api.majal.test/top.rsc"',
        })
        .mockResolvedValueOnce({
          success: true,
          data: {
            script: '/ip address add address=10.250.0.2/24 interface=wg-majal',
            oneLiner: '/tool fetch url="https://api.majal.test/nested.rsc"',
          },
        })
        .mockResolvedValueOnce({
          success: true,
          script: '/system identity set name=majal',
        })
        .mockResolvedValueOnce({
          success: false,
          error: 'Provisioning disabled',
        })
        .mockResolvedValueOnce({
          success: true,
          script: '   ',
        })
        .mockRejectedValueOnce({
          response: { data: { error: 'Router not found' } },
        }),
    })
    const transport = createHttpRouterFleetTransport(api)

    await expect(transport.getProvisionScript('router-1')).resolves.toEqual({
      script: '/interface wireguard add name=wg-majal',
      oneLiner: '/tool fetch url="https://api.majal.test/top.rsc"',
    })
    await expect(transport.getProvisionScript('router-2')).resolves.toEqual({
      script: '/ip address add address=10.250.0.2/24 interface=wg-majal',
      oneLiner: '/tool fetch url="https://api.majal.test/nested.rsc"',
    })
    await expect(transport.getProvisionScript('router-3')).resolves.toEqual({
      script: '/system identity set name=majal',
      oneLiner: '',
    })
    await expect(transport.getProvisionScript('router-4')).rejects.toThrow('Provisioning disabled')
    await expect(transport.getProvisionScript('router-5')).rejects.toThrow(
      'Empty script returned from server'
    )
    await expect(transport.getProvisionScript('router-6')).rejects.toThrow('Router not found')
  })

  it('unwraps getRouterInterfaces and configureHotspot responses and surfaces errors', async () => {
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
    const api = createMockApi({
      getRouterInterfaces: vi
        .fn()
        .mockResolvedValueOnce({ success: true, data: sampleInterfaces })
        .mockRejectedValueOnce({ response: { data: { error: 'Router unreachable' } } }),
      configureHotspot: vi
        .fn()
        .mockResolvedValueOnce({ success: true, data: configuredRouter })
        .mockRejectedValueOnce({ response: { data: { error: 'Cannot configure WAN port' } } }),
    } as any)
    const transport = createHttpRouterFleetTransport(api as any)

    await expect(transport.getRouterInterfaces('router-1')).resolves.toEqual(sampleInterfaces)
    await expect(transport.getRouterInterfaces('router-1')).rejects.toThrow('Router unreachable')

    await expect(
      transport.configureHotspot('router-1', { ports: ['ether2'], antiShare: true })
    ).resolves.toEqual(configuredRouter)
    await expect(
      transport.configureHotspot('router-1', { ports: ['ether1'], antiShare: false })
    ).rejects.toThrow('Cannot configure WAN port')
  })
})
