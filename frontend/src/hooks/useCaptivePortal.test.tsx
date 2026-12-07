import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import toast from 'react-hot-toast'
import { useCaptivePortal } from './useCaptivePortal'
import { createHttpCaptivePortalTransport } from '../modules/captive-portal'
import { createHttpClient } from '../modules/http'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

function TestHost({
  overrides,
  onSnapshot,
}: {
  overrides?: Parameters<typeof useCaptivePortal>[0]
  onSnapshot: (snap: ReturnType<typeof useCaptivePortal>) => void
}) {
  const snap = useCaptivePortal(overrides)
  onSnapshot(snap)
  return null
}

describe('useCaptivePortal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('syncs search params into the module and disposes on unmount', async () => {
    let latest: ReturnType<typeof useCaptivePortal> | null = null
    const readLatest = () => latest
    const disposeSpy = vi.fn()
    const baseSnapshot = {
      branding: null,
      portalNotFound: false,
      routers: [],
      plans: [],
      displayedPlans: [],
      selectedRouter: null,
      selectedPlan: null,
      isChangingLocation: false,
      unrecognizedRouterParam: null,
      loadingData: false,
      session: null,
      checkout: { phase: 'idle' as const },
      trialStatus: null,
      trialCountdown: { display: '', remainingSeconds: 0, isExpired: false, isWarning: false },
      trialLoading: false,
      trialExpiredBanner: false,
      guestContact: { isOpen: false, phone: '', email: '', errors: {}, pendingPlan: null },
    }
    const syncQuery = vi.fn().mockResolvedValue(undefined)
    const customModule = {
      getSnapshot: () => baseSnapshot,
      subscribe: () => () => {},
      syncQuery,
      selectRouter: vi.fn(),
      setChangingLocation: vi.fn(),
      selectPlan: vi.fn(),
      pay: vi.fn().mockResolvedValue(undefined),
      setGuestContact: vi.fn(),
      submitGuestContact: vi.fn().mockResolvedValue(undefined),
      dismissGuestContact: vi.fn(),
      startTrial: vi.fn().mockResolvedValue(undefined),
      dismissPayment: vi.fn(),
      dispose: disposeSpy,
    }

    const { unmount } = render(
      <MemoryRouter initialEntries={['/?routerId=router-1&mac=00:11&ip=10.0.0.1&phone=0712&email=a@b.com']}>
        <TestHost
          overrides={{ module: customModule }}
          onSnapshot={(snap) => {
            latest = snap
          }}
        />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(syncQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          routerId: 'router-1',
          mac: '00:11',
          ip: '10.0.0.1',
          phone: '0712',
          email: 'a@b.com',
        })
      )
    })

    const resolved = readLatest()
    expect(resolved).not.toBeNull()
    expect(typeof resolved?.pay).toBe('function')
    expect(typeof resolved?.setGuestContact).toBe('function')
    expect(typeof resolved?.submitGuestContact).toBe('function')
    expect(typeof resolved?.dismissGuestContact).toBe('function')
    expect(typeof resolved?.dismissPayment).toBe('function')
    unmount()
    expect(disposeSpy).toHaveBeenCalledTimes(1)
  })

  it('routes transport errors through react-hot-toast notifier', async () => {
    const client = createHttpClient({
      transport: async ({ url }) => {
        if (url === '/public/routers') {
          return {
            status: 200,
            data: {
              success: true,
              data: [{ id: 'router-1', name: 'Hub 1', location: 'Westlands' }],
            },
          }
        }
        return {
          status: 500,
          data: { success: false, error: 'Catalog load failed' },
        }
      },
    })

    render(
      <MemoryRouter initialEntries={['/?routerId=router-1']}>
        <TestHost
          overrides={{ transport: createHttpCaptivePortalTransport(client) }}
          onSnapshot={() => {}}
        />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Catalog load failed')
    })
  })
})
