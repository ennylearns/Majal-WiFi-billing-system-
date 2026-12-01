import { describe, expect, it, vi } from 'vitest'
import { createHttpCaptivePortalTransport } from './httpTransport'
import type { Plan, PublicRouter } from '../../types'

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

describe('httpTransport', () => {
  it('unwraps routers and plans from ApiResponse envelopes', async () => {
    const api = {
      getRouters: vi.fn().mockResolvedValue({ success: true, data: sampleRouters }),
      getPlans: vi.fn().mockResolvedValue({ success: true, data: samplePlans }),
    }
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).resolves.toEqual(sampleRouters)
    await expect(transport.getPlans()).resolves.toEqual(samplePlans)
  })

  it('throws normalized error when response envelope reports failure', async () => {
    const api = {
      getRouters: vi.fn().mockResolvedValue({ success: false, error: 'Routers unavailable' }),
      getPlans: vi.fn().mockResolvedValue({ success: false, error: 'Plans unavailable' }),
    }
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).rejects.toThrow('Routers unavailable')
    await expect(transport.getPlans()).rejects.toThrow('Plans unavailable')
  })

  it('normalizes Axios-style error responses into Error messages', async () => {
    const api = {
      getRouters: vi.fn().mockRejectedValue({ response: { data: { error: 'Backend down' } } }),
      getPlans: vi.fn().mockRejectedValue(new Error('Timeout')),
    }
    const transport = createHttpCaptivePortalTransport(api)

    await expect(transport.getRouters()).rejects.toThrow('Backend down')
    await expect(transport.getPlans()).rejects.toThrow('Timeout')
  })
})
