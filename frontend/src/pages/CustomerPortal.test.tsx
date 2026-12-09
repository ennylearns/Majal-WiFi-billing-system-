import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CustomerPortal from './CustomerPortal'
import { useCaptivePortal } from '../hooks/useCaptivePortal'
import type { Plan, PublicRouter } from '../types'

vi.mock('../hooks/useCaptivePortal', () => ({
  useCaptivePortal: vi.fn(),
}))

let mockIsAdmin = false

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    isAdmin: mockIsAdmin,
  }),
}))

const mockRouters: PublicRouter[] = [
  { id: 'router-1', name: 'Westlands Hub #02', location: 'Westlands Hub #02' },
  { id: 'router-2', name: 'Kilimani Center', location: 'Kilimani Center' },
]

const mockPlans: Plan[] = [
  {
    id: 'plan-1',
    name: '1 Hour Pass',
    price: 50,
    duration: 1,
    speedLimit: '15 Mbps',
    dataLimit: 'Unlimited',
    routerId: 'router-1',
    router: mockRouters[0],
    isActive: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'plan-2',
    name: '24 Hours Unlimited',
    price: 150,
    duration: 24,
    speedLimit: '25 Mbps',
    dataLimit: 'Unlimited',
    routerId: 'router-1',
    router: mockRouters[0],
    isActive: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
]

function createPortalHookState(
  overrides?: Partial<ReturnType<typeof useCaptivePortal>>
): ReturnType<typeof useCaptivePortal> {
  return {
    branding: null,
    portalNotFound: false,
    routers: mockRouters,
    plans: mockPlans,
    displayedPlans: mockPlans,
    selectedRouter: mockRouters[0],
    selectedPlan: null,
    isChangingLocation: false,
    unrecognizedRouterParam: null,
    unrecognizedParam: null,
    loadingData: false,
    session: null,
    checkout: { phase: 'idle' },
    trialStatus: { status: 'ELIGIBLE', isEligible: true, inCooldown: false },
    trialCountdown: { display: '', remainingSeconds: 0, isExpired: false, isWarning: false },
    trialLoading: false,
    trialExpiredBanner: false,
    guestContact: {
      isOpen: false,
      phone: '',
      email: '',
      errors: {},
      pendingPlan: null,
    },
    selectRouter: vi.fn(),
    setChangingLocation: vi.fn(),
    selectPlan: vi.fn(),
    pay: vi.fn().mockResolvedValue(undefined),
    setGuestContact: vi.fn(),
    submitGuestContact: vi.fn().mockResolvedValue(undefined),
    dismissGuestContact: vi.fn(),
    startTrial: vi.fn().mockResolvedValue(undefined),
    dismissPayment: vi.fn(),
    ...overrides,
  }
}

function renderPortal(stateOverrides?: Partial<ReturnType<typeof useCaptivePortal>>) {
  const state = createPortalHookState(stateOverrides)
  vi.mocked(useCaptivePortal).mockReturnValue(state)
  render(
    <MemoryRouter>
      <CustomerPortal />
    </MemoryRouter>
  )
  return state
}

describe('CustomerPortal UI wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsAdmin = false
  })

  it('renders brand header, location picker, unrecognized param warning, and wires router selection', () => {
    const state = renderPortal({
      isChangingLocation: true,
      unrecognizedParam: 'unknown-hub',
    })

    expect(screen.getAllByText(/MAJAL/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/ISP/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/Unknown location/i)).toBeInTheDocument()
    expect(screen.getByText('unknown-hub')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /change location/i }))
    expect(state.setChangingLocation).toHaveBeenCalledWith(false)

    fireEvent.click(screen.getByRole('button', { name: /Kilimani Center/i }))
    expect(state.selectRouter).toHaveBeenCalledWith('router-2')
  })

  it('only renders the Admin link when isAdmin is true', () => {
    mockIsAdmin = false
    renderPortal()
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument()

    cleanup()
    mockIsAdmin = true
    renderPortal()
    expect(screen.getByRole('link', { name: /^admin$/i })).toHaveAttribute('href', '/admin')
  })

  it('renders plan list, selected state, and wires selectPlan and pay actions', () => {
    const state = renderPortal({ selectedPlan: mockPlans[0] })

    const selectedRow = screen.getByRole('button', { name: /^1 Hour Pass/i })
    expect(selectedRow).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: /24 Hours Unlimited/i }))
    expect(state.selectPlan).toHaveBeenCalledWith(mockPlans[1])

    fireEvent.click(screen.getByRole('button', { name: /Pay.*1 Hour Pass/i }))
    expect(state.pay).toHaveBeenCalledWith(mockPlans[0])
  })

  it('renders free trial row when eligible, hides it during active or just-expired trial, and shows cooldown and paid banners', () => {
    const eligibleState = renderPortal()
    fireEvent.click(screen.getByRole('button', { name: /try free/i }))
    expect(eligibleState.startTrial).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    cleanup()
    renderPortal({
      session: {
        kind: 'trial',
        status: 'ACTIVE',
        planName: '10-Minute Free Trial',
        endTime: '2026-01-01T10:10:00.000Z',
      },
      trialStatus: {
        status: 'ACTIVE',
        isEligible: false,
        inCooldown: false,
      },
      trialCountdown: {
        display: '01:30',
        remainingSeconds: 90,
        isExpired: false,
        isWarning: true,
      },
    })

    expect(screen.getByRole('status', { name: /trial countdown/i })).toBeInTheDocument()
    const timer = screen.getByTestId('trial-countdown')
    expect(timer).toHaveTextContent('01:30')
    expect(timer).toHaveClass('animate-pulse')
    expect(screen.queryByRole('button', { name: /try free/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Try the connection before you pay/i)).not.toBeInTheDocument()

    vi.clearAllMocks()
    cleanup()
    renderPortal({
      session: null,
      trialStatus: {
        status: 'ACTIVE',
        isEligible: false,
        inCooldown: false,
      },
      trialExpiredBanner: true,
    })

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/Free trial ended/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try free/i })).not.toBeInTheDocument()

    vi.clearAllMocks()
    cleanup()
    renderPortal({
      trialStatus: {
        status: 'COOLDOWN',
        isEligible: false,
        inCooldown: true,
        remainingHours: 18,
        remainingMinutes: 30,
      },
      trialExpiredBanner: true,
    })

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/Free trial ended/i)).toBeInTheDocument()
    expect(screen.getByText(/Next free trial in 18h 30m/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try free/i })).not.toBeInTheDocument()

    vi.clearAllMocks()
    cleanup()
    renderPortal({
      session: {
        kind: 'paid',
        status: 'ACTIVE',
        planName: '1 Hour Pass',
        endTime: '2026-01-01T12:00:00.000Z',
      },
    })

    expect(screen.getByTestId('paid-plan-active-banner')).toBeInTheDocument()
    expect(screen.getByText(/Connected · 1 Hour Pass/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try free/i })).not.toBeInTheDocument()
  })

  it('renders Guest Contact modal with errors and wires change, submit, and dismiss actions', () => {
    const state = renderPortal({
      guestContact: {
        isOpen: true,
        phone: '0712345678',
        email: '',
        errors: { email: 'Email address is required' },
        pendingPlan: mockPlans[0],
      },
    })

    expect(screen.getByTestId('identity-prompt-modal')).toBeInTheDocument()
    expect((screen.getByLabelText(/Phone Number/i) as HTMLInputElement).value).toBe('0712345678')
    expect(screen.getByText('Email address is required')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'guest@example.com' },
    })
    expect(state.setGuestContact).toHaveBeenCalledWith({ email: 'guest@example.com' })

    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/i }))
    expect(state.submitGuestContact).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(state.dismissGuestContact).toHaveBeenCalledTimes(1)
  })

  it('renders checkout modal phases and wires dismissPayment and selectPlan actions', () => {
    renderPortal({
      checkout: { phase: 'initiating', plan: mockPlans[0] },
    })
    expect(screen.getByText(/Redirecting to Checkout/i)).toBeInTheDocument()

    vi.clearAllMocks()
    cleanup()
    renderPortal({
      checkout: { phase: 'verifying', reference: 'chk_1', plan: mockPlans[0] },
    })
    expect(screen.getByText(/Confirming Payment/i)).toBeInTheDocument()

    vi.clearAllMocks()
    cleanup()
    const cancelledState = renderPortal({ checkout: { phase: 'cancelled' } })
    expect(screen.getByText(/Payment Cancelled/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }))
    expect(cancelledState.dismissPayment).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    cleanup()
    const failedState = renderPortal({
      checkout: { phase: 'failed', message: 'Card declined' },
    })
    expect(screen.getByText(/Payment Failed/i)).toBeInTheDocument()
    expect(screen.getByText('Card declined')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Try Again/i }))
    expect(failedState.dismissPayment).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    cleanup()
    const timeoutState = renderPortal({ checkout: { phase: 'timeout' } })
    expect(screen.getByText(/Payment Verification Timeout/i)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /Close/i })[1])
    expect(timeoutState.dismissPayment).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    cleanup()
    const completedState = renderPortal({
      session: {
        kind: 'paid',
        status: 'ACTIVE',
        planName: '1 Hour Pass',
        endTime: '2026-01-01T12:00:00.000Z',
      },
      checkout: { phase: 'completed', plan: mockPlans[0] },
    })
    expect(screen.getByText(/Internet Activated/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Start Browsing/i }))
    expect(completedState.dismissPayment).toHaveBeenCalledTimes(1)
    expect(completedState.selectPlan).toHaveBeenCalledWith(null)
  })

  it('handles unconfigured payment gateway gracefully while keeping Free Trial available', () => {
    const state = renderPortal({
      checkout: { phase: 'failed', message: 'Online payments not yet configured' },
      trialStatus: { status: 'ELIGIBLE', isEligible: true, inCooldown: false },
    })

    expect(screen.getByText(/Payments Unavailable/i)).toBeInTheDocument()
    expect(screen.getByText('Online payments not yet configured')).toBeInTheDocument()
    const tryFreeBtn = screen.getByRole('button', { name: /Try free/i })
    expect(tryFreeBtn).not.toBeDisabled()
    fireEvent.click(tryFreeBtn)
    expect(state.startTrial).toHaveBeenCalledTimes(1)
  })

  it('renders operator branding, custom trial duration, and support contact, and hides trial when disabled', () => {
    renderPortal({
      branding: {
        id: 'op-1',
        name: 'Alpha WiFi',
        slug: 'alpha-wifi',
        logoUrl: 'https://cdn.example.com/alpha.png',
        supportPhone: '+2348011111111',
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 25,
      },
    })

    expect(screen.getByText('Alpha WiFi')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Alpha WiFi' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/alpha.png'
    )
    expect(screen.getByText('25-minute free trial')).toBeInTheDocument()
    expect(screen.getByText('Support: +2348011111111')).toBeInTheDocument()

    cleanup()
    renderPortal({
      branding: {
        id: 'op-1',
        name: 'Alpha WiFi',
        slug: 'alpha-wifi',
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: false,
        freeTrialDurationMinutes: 10,
      },
    })
    expect(screen.queryByText(/free trial/i)).not.toBeInTheDocument()

    cleanup()
    renderPortal({ portalNotFound: true })
    expect(screen.getByText('Portal not found')).toBeInTheDocument()
  })

  it('displays "Service temporarily unavailable" and pauses new purchases when operator is soft-locked', () => {
    const state = renderPortal({
      branding: {
        id: 'op-1',
        name: 'Locked WiFi',
        slug: 'locked-wifi',
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
        subscriptionStatus: 'SOFT_LOCKED',
        serviceUnavailable: true,
      },
    })

    expect(screen.getByText(/Service temporarily unavailable/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pay/i })).not.toBeInTheDocument()
    expect(state.pay).not.toHaveBeenCalled()
  })
})
