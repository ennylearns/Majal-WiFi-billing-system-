import { describe, expect, it } from 'vitest'
import { createHttpClient } from '../http'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from '../http'
import { createHttpCaptivePortalTransport } from './httpTransport'
import type { Plan, StartTrialResponse } from '../../types'

const samplePlan: Plan = {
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
  router: { id: 'r1', name: 'Hub 1', location: 'Westlands' },
}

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
  it('maps startTrial success, 429 cooldown, 200 inCooldown, and validator errors into typed outcomes or HttpError', async () => {
    const session: StartTrialResponse['session'] = {
      id: 'trial-1',
      sessionToken: 'tok-trial-1',
      startTime: '2026-01-01T10:00:00.000Z',
      endTime: '2026-01-01T10:10:00.000Z',
      durationMinutes: 10,
    }
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return { status: 200, data: { success: true, data: { message: 'Activated', session } } }
      }
      if (call === 2) {
        return {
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
        }
      }
      if (call === 3) {
        return {
          status: 200,
          data: {
            success: false,
            error: 'Trial already used recently',
            inCooldown: true,
            remainingHours: 1,
            remainingMinutes: 5,
            remainingSeconds: 3900,
            cooldownEndsAt: '2026-01-01T11:05:00.000Z',
          },
        }
      }
      if (call === 4) {
        return {
          status: 400,
          data: { success: false, errors: [{ msg: 'Valid MAC address required', param: 'macAddress' }] },
        }
      }
      return { status: 400, data: { error: 'Router not found' } }
    })

    const transport = createHttpCaptivePortalTransport(createHttpClient({ transport: stub }))

    await expect(
      transport.startTrial({ routerId: 'r1', macAddress: '00:11:22:33:44:55' })
    ).resolves.toEqual({
      kind: 'started',
      session,
    })
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/public/trial/start',
      data: { routerId: 'r1', macAddress: '00:11:22:33:44:55' },
    })

    await expect(
      transport.startTrial({ routerId: 'r1', macAddress: '00:11:22:33:44:55' })
    ).resolves.toEqual({
      kind: 'cooldown',
      message: 'Free trial in cooldown',
      remainingHours: 12,
      remainingMinutes: 45,
      remainingSeconds: 45900,
      cooldownEndsAt: '2026-01-02T10:00:00.000Z',
    })

    await expect(
      transport.startTrial({ routerId: 'r1', macAddress: '00:11:22:33:44:55' })
    ).resolves.toEqual({
      kind: 'cooldown',
      message: 'Trial already used recently',
      remainingHours: 1,
      remainingMinutes: 5,
      remainingSeconds: 3900,
      cooldownEndsAt: '2026-01-01T11:05:00.000Z',
    })

    await expect(
      transport.startTrial({ routerId: 'r1', macAddress: 'bad-mac' })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Valid MAC address required',
    })

    await expect(
      transport.startTrial({ routerId: 'missing', macAddress: '00:11:22:33:44:55' })
    ).rejects.toThrow('Router not found')
  })

  it('unwraps connect result from POST /public/connect and surfaces HttpError', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              message: 'Connected',
              session: {
                id: 's1',
                plan: '10-Minute Free Trial',
                endTime: '2026-01-01T10:10:00.000Z',
              },
            },
          },
        }
      }
      return { status: 400, data: { error: 'Invalid or expired session' } }
    })

    const transport = createHttpCaptivePortalTransport(createHttpClient({ transport: stub }))

    await expect(transport.connect('tok-trial-1')).resolves.toEqual({
      planName: '10-Minute Free Trial',
      endTime: '2026-01-01T10:10:00.000Z',
    })
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/public/connect',
      data: { sessionToken: 'tok-trial-1' },
    })
    await expect(transport.connect('bad-tok')).rejects.toThrow('Invalid or expired session')
  })

  it('classifies initiatePayment responses and surfaces express-validator and gateway HttpErrors', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      switch (call) {
        case 1:
          return {
            status: 200,
            data: {
              success: true,
              data: {
                reference: 'ref_live_1',
                access_code: 'ac_1',
                authorization_url: 'https://checkout.bachs.io/live_1',
              },
            },
          }
        case 2:
          return {
            status: 200,
            data: {
              success: true,
              reference: 'ref_flat_2',
              access_code: 'ac_2',
              authorization_url: 'https://checkout.bachs.io/live_2',
            },
          }
        case 3:
          return {
            status: 200,
            data: {
              success: true,
              data: {
                reference: 'ref_mock_3',
                access_code: 'ac_3',
                authorization_url: 'https://checkout.bachs.io/mock/ref_mock_3',
              },
            },
          }
        case 4:
          return {
            status: 200,
            data: {
              success: true,
              data: {
                reference: 'ref_no_url_4',
                access_code: 'ac_4',
              },
            },
          }
        case 5:
          return {
            status: 200,
            data: {
              success: true,
              data: {
                access_code: 'ac_missing_ref',
              },
            },
          }
        case 6:
          return {
            status: 200,
            data: {
              success: false,
              error: 'Minimum amount is 100',
            },
          }
        case 7:
          return {
            status: 400,
            data: {
              success: false,
              errors: [{ msg: 'Valid phone number required', param: 'phone' }],
            },
          }
        case 8:
          return {
            status: 502,
            data: {
              success: false,
              error: 'Payment Gateway rejected transaction',
            },
          }
        default:
          return { status: 404, data: { error: 'Plan not found or inactive' } }
      }
    })

    const transport = createHttpCaptivePortalTransport(createHttpClient({ transport: stub }))

    await expect(
      transport.initiatePayment({
        planId: 'p1',
        amount: 50,
        phone: '0712345678',
        email: 'guest@example.com',
      })
    ).resolves.toEqual({
      kind: 'redirect',
      reference: 'ref_live_1',
      authorizationUrl: 'https://checkout.bachs.io/live_1',
    })
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/public/payment',
      data: {
        planId: 'p1',
        amount: 50,
        phone: '0712345678',
        email: 'guest@example.com',
      },
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).resolves.toEqual({
      kind: 'redirect',
      reference: 'ref_flat_2',
      authorizationUrl: 'https://checkout.bachs.io/live_2',
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).resolves.toEqual({
      kind: 'poll',
      reference: 'ref_mock_3',
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).resolves.toEqual({
      kind: 'poll',
      reference: 'ref_no_url_4',
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).rejects.toThrow(
      'No payment reference returned from server'
    )

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).rejects.toMatchObject({
      status: 200,
      message: 'Minimum amount is 100',
    })

    await expect(
      transport.initiatePayment({ planId: 'p1', amount: 50, phone: 'invalid' })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Valid phone number required',
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).rejects.toMatchObject({
      status: 502,
      message: 'Payment Gateway rejected transaction',
    })

    await expect(transport.initiatePayment({ planId: 'p1', amount: 50 })).rejects.toThrow(
      'Plan not found or inactive'
    )
  })

  it('normalizes lowercase backend payment statuses and preserves sessionToken and payment plan', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return { status: 200, data: { success: true, data: { status: 'pending' } } }
      }
      if (call === 2) {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              status: 'completed',
              sessionToken: 'tok-paid-1',
              payment: {
                id: 'pay-1',
                userId: 'u-1',
                planId: 'p1',
                amount: 50,
                status: 'COMPLETED',
                paymentMethod: 'BACHS',
                createdAt: '2026-01-01',
                updatedAt: '2026-01-01',
                plan: samplePlan,
              },
            },
          },
        }
      }
      if (call === 3) {
        return { status: 200, data: { success: true, data: { status: 'failed' } } }
      }
      if (call === 4) {
        return { status: 200, data: { success: true, data: { status: 'cancelled' } } }
      }
      return { status: 404, data: { error: 'Payment not found' } }
    })

    const transport = createHttpCaptivePortalTransport(createHttpClient({ transport: stub }))

    await expect(transport.getPaymentStatus('ref-1', { phone: '0712345678' })).resolves.toEqual({
      status: 'PENDING',
      sessionToken: undefined,
      plan: undefined,
    })
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/public/payment/status/ref-1',
      params: { phone: '0712345678' },
    })

    await expect(transport.getPaymentStatus('ref-1')).resolves.toEqual({
      status: 'COMPLETED',
      sessionToken: 'tok-paid-1',
      plan: samplePlan,
    })

    await expect(transport.getPaymentStatus('ref-1')).resolves.toEqual({
      status: 'FAILED',
      sessionToken: undefined,
      plan: undefined,
    })

    await expect(transport.getPaymentStatus('ref-1')).resolves.toEqual({
      status: 'CANCELLED',
      sessionToken: undefined,
      plan: undefined,
    })

    await expect(transport.getPaymentStatus('missing')).rejects.toThrow('Payment not found')
  })

  it('posts /public/session/resume and unwraps active and inactive session responses', async () => {
    let call = 0
    const { transport: stub, requests } = createStubTransport(async () => {
      call += 1
      if (call === 1) {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              active: true,
              session: {
                id: 'sess-1',
                kind: 'paid',
                planName: '2 Hour Pass',
                startTime: '2026-01-01T10:00:00.000Z',
                endTime: '2026-01-01T12:00:00.000Z',
                routerId: 'r1',
              },
            },
          },
        }
      }
      return {
        status: 200,
        data: { success: true, data: { active: false } },
      }
    })

    const transport = createHttpCaptivePortalTransport(createHttpClient({ transport: stub }))

    await expect(
      transport.resumeSession?.({
        macAddress: 'aa:bb:cc:dd:ee:ff',
        routerId: 'r1',
        ipAddress: '10.5.50.10',
      })
    ).resolves.toEqual({
      active: true,
      session: {
        id: 'sess-1',
        kind: 'paid',
        planName: '2 Hour Pass',
        startTime: '2026-01-01T10:00:00.000Z',
        endTime: '2026-01-01T12:00:00.000Z',
        routerId: 'r1',
      },
    })
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/public/session/resume',
      data: {
        macAddress: 'aa:bb:cc:dd:ee:ff',
        routerId: 'r1',
        ipAddress: '10.5.50.10',
      },
    })

    await expect(
      transport.resumeSession?.({
        macAddress: 'aa:bb:cc:dd:ee:ff',
        routerId: 'r1',
      })
    ).resolves.toEqual({ active: false })
    expect(requests[1].data).toEqual({
      macAddress: 'aa:bb:cc:dd:ee:ff',
      routerId: 'r1',
    })
  })
})
