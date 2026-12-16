import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { useCaptivePortal } from './useCaptivePortal'
import type { AdminAuthStorage } from '../modules/admin-auth'
import type { CaptivePortalNotifier } from '../modules/captive-portal'
import type { HttpTransport, HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'

function createFakeStorage(): AdminAuthStorage {
  return {
    read: () => ({ token: null, userJson: null, lastVerifiedRaw: null }),
    write: () => {},
    clear: () => {},
  }
}

type CaptivePortalNotice = Parameters<CaptivePortalNotifier>[0]

function TestHost({
  notifier,
  onSnapshot,
}: {
  notifier: (notice: CaptivePortalNotice) => void
  onSnapshot: (snap: ReturnType<typeof useCaptivePortal>) => void
}) {
  const snap = useCaptivePortal({ notifier })
  onSnapshot(snap)
  return null
}

function renderHookWithRuntime({
  initialEntry,
  transport,
}: {
  initialEntry: string
  transport: HttpTransport
}) {
  const notices: CaptivePortalNotice[] = []
  let latest: ReturnType<typeof useCaptivePortal> | null = null
  const runtime = createRuntime({
    transport,
    storage: createFakeStorage(),
    clock: { now: () => 1_700_000_000_000 },
  })

  const view = render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <RuntimeProvider runtime={runtime}>
        <TestHost
          notifier={(notice) => notices.push(notice)}
          onSnapshot={(snap) => {
            latest = snap
          }}
        />
      </RuntimeProvider>
    </MemoryRouter>
  )

  return {
    ...view,
    notices,
    getLatest: () => latest,
  }
}

describe('useCaptivePortal', () => {
  it('syncs search params through RuntimeProvider into real captivePortalModule', async () => {
    const requests: HttpTransportRequest[] = []
    const { getLatest } = renderHookWithRuntime({
      initialEntry: '/?routerId=router-1&mac=00:11&ip=10.0.0.1&phone=0712&email=a@b.com',
      transport: async (request) => {
        requests.push(request)
        if (request.url === '/public/portal' || request.url === '/public/routers') {
          return {
            status: 200,
            data: {
              success: true,
              data:
                request.url === '/public/portal'
                  ? {
                      operator: null,
                      routers: [{ id: 'router-1', name: 'Hub 1', location: 'Westlands' }],
                      plans: [
                        {
                          id: 'plan-1',
                          name: '1 Hour Pass',
                          price: 50,
                          duration: 1,
                          speedLimit: '15 Mbps',
                          dataLimit: 'Unlimited',
                          routerId: 'router-1',
                          isActive: true,
                          createdAt: '2026-01-01',
                          updatedAt: '2026-01-01',
                        },
                      ],
                    }
                  : [{ id: 'router-1', name: 'Hub 1', location: 'Westlands' }],
            },
          }
        }
        if (request.url.startsWith('/public/plans')) {
          return {
            status: 200,
            data: {
              success: true,
              data: [
                {
                  id: 'plan-1',
                  name: '1 Hour Pass',
                  price: 50,
                  duration: 1,
                  speedLimit: '15 Mbps',
                  dataLimit: 'Unlimited',
                  routerId: 'router-1',
                  isActive: true,
                  createdAt: '2026-01-01',
                  updatedAt: '2026-01-01',
                },
              ],
            },
          }
        }
        if (request.url.startsWith('/public/trial/status')) {
          return {
            status: 200,
            data: {
              success: true,
              data: { status: 'ELIGIBLE', isEligible: true, inCooldown: false },
            },
          }
        }
        return { status: 404, data: { error: 'Not found' } }
      },
    })

    await waitFor(() => {
      expect(getLatest()?.selectedRouter?.id).toBe('router-1')
      expect(getLatest()?.displayedPlans).toHaveLength(1)
    })

    expect(
      requests.some((r) => r.url === '/public/portal' && r.params?.routerId === 'router-1')
    ).toBe(true)
    expect(
      requests.some(
        (r) =>
          r.url === '/public/trial/status' &&
          r.params?.macAddress === '00:11' &&
          r.params?.routerId === 'router-1'
      )
    ).toBe(true)
  })

  it('routes transport errors through the injected notifier', async () => {
    const { notices } = renderHookWithRuntime({
      initialEntry: '/?routerId=router-1',
      transport: async () => ({
        status: 500,
        data: { success: false, error: 'Catalog load failed' },
      }),
    })

    await waitFor(() => {
      expect(notices).toContainEqual({
        level: 'error',
        message: 'Catalog load failed',
      })
    })
  })
})
