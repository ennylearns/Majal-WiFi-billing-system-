import { describe, expect, it, vi } from 'vitest'
import { createHttpCaptivePortalTransport } from './httpTransport'
import type { Plan, PublicRouter, StartTrialResponse, TrialStatus } from '../../types'

const sampleRouters: PublicRouter[] = [
  { id: 'r1', name: 'Hub 1', location: 'Westlands' },
]

const samplePlans: Plan[] = [
  {
    id: 'p1',
    name: '1 Hour',
    price: 50,
    duration: 1,
    speedLimit: '10 Mbps',
    dataLimit: 'Unlimited',
    isActive: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    routerId: 'r1',
    router: sampleRouters[0],
  },
]

function createMockApi(overrides?: Partial<Parameters<typeof createHttpCaptivePortalTransport>[0]>) {
  return {
    getRouters: vi.fn().mockResolvedValue({ success: true, data: sampleRouters }),
    getPlans: vi.fn().mockResolvedValue({ success: true, data: samplePlans }),
    getTrialStatus: vi.fn(),
    startTrial: vi.fn(),
    connect: vi.fn(),
    ...overrides,
  }
}

describe('httpTransport', () => {
  it('unwraps routers and plans from ApiResponse envelopes', async () => {
    const api = createMockApi()
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).resolves.toEqual(sampleRouters)
    await expect(transport.getPlans()).resolves.toEqual(samplePlans)
  })

  it('throws normalized error when response envelope reports failure', async () => {
    const api = createMockApi({
      getRouters: vi.fn().mockResolvedValue({ success: false, error: 'Routers unavailable' }),
      getPlans: vi.fn().mockResolvedValue({ success: false, error: 'Plans unavailable' }),
    })
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).rejects.toThrow('Routers unavailable')
    await expect(transport.getPlans()).rejects.toThrow('Plans unavailable')
  })

  it('normalizes Axios-style error responses into Error messages', async () => {
    const api = createMockApi({
      getRouters: vi.fn().mockRejectedValue({ response: { data: { error: 'Backend down' } } }),
      getPlans: vi.fn().mockRejectedValue(new Error('Timeout')),
    })
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).rejects.toThrow('Backend down')
    await expect(transport.getPlans()).rejects.toThrow('Timeout')
  })

  it('unwraps trial status from ApiResponse envelope and normalizes errors', async () => {
    const trialStatus: TrialStatus = {
      status: 'ELIGIBLE',
      isEligible: true,
      inCooldown: false,
    }
    const api = createMockApi({
      getTrialStatus: vi
        .fn()
        .mockResolvedValueOnce({ success: true, data: trialStatus })
        .mockRejectedValueOnce({ response: { data: { error: 'Invalid MAC address' } } }),
    })
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getTrialStatus?.('00:11:22:33:44:55')).resolves.toEqual(trialStatus)
    expect(api.getTrialStatus).toHaveBeenCalledWith('00:11:22:33:44:55')
    await expect(transport.getTrialStatus?.('bad')).rejects.toThrow('Invalid MAC address')
  })

  it('maps startTrial success and HTTP 429 cooldown responses into typed outcomes', async () => {
    const session: StartTrialResponse['session'] = {
      id: 'trial-1',
      sessionToken: 'tok-trial-1',
      startTime: '2026-01-01T10:00:00.000Z',
      endTime: '2026-01-01T10:10:00.000Z',
      durationMinutes: 10,
    }
    const api = createMockApi({
      startTrial: vi
        .fn()
        .mockResolvedValueOnce({
          success: true,
          data: { message: 'Activated', session },
        })
        .mockRejectedValueOnce({
          response: {
            status: 429,
            data: {
              success: false,
              error: 'Free trial in cooldown',
              inCooldown: true,
              remainingHours: 12,
              remainingMinutes: 45,
              remainingSeconds: 45900,
              cooldownEndsAt: '2026-01-02T10:00:00.000Z',
            },
          },
        })
        .mockRejectedValueOnce({
          response: {
            status: 400,
            data: { error: 'Router not found' },
          },
        }),
    })
    const transport = createHttpCaptivePortalTransport(api)

    await expect(
      transport.startTrial?.({ routerId: 'r1', macAddress: '00:11:22:33:44:55' })
    ).resolves.toEqual({
      kind: 'started',
      session,
    })

    await expect(
      transport.startTrial?.({ routerId: 'r1', macAddress: '00:11:22:33:44:55' })
    ).resolves.toEqual({
      kind: 'cooldown',
      message: 'Free trial in cooldown',
      remainingHours: 12,
      remainingMinutes: 45,
      remainingSeconds: 45900,
      cooldownEndsAt: '2026-01-02T10:00:00.000Z',
    })

    await expect(
      transport.startTrial?.({ routerId: 'missing', macAddress: '00:11:22:33:44:55' })
    ).rejects.toThrow('Router not found')
  })

  it('unwraps connect result and normalizes errors', async () => {
    const api = createMockApi({
      connect: vi
        .fn()
        .mockResolvedValueOnce({
          success: true,
          data: {
            message: 'Connected',
            session: {
              id: 's1',
              plan: '10-Minute Free Trial',
              endTime: '2026-01-01T10:10:00.000Z',
            },
          },
        })
        .mockRejectedValueOnce({ response: { data: { error: 'Invalid or expired session' } } }),
    })
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.connect?.('tok-trial-1')).resolves.toEqual({
      planName: '10-Minute Free Trial',
      endTime: '2026-01-01T10:10:00.000Z',
    })
    expect(api.connect).toHaveBeenCalledWith({ sessionToken: 'tok-trial-1' })
    await expect(transport.connect?.('bad-tok')).rejects.toThrow('Invalid or expired session')
  })
})
