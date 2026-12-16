import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import PlatformOperatorsManagement from './PlatformOperatorsManagement'
import type { HttpTransport, HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'
import type { PlatformOperator } from '../types'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

function makeOperator(overrides: Partial<PlatformOperator> = {}): PlatformOperator {
  return {
    id: 'op-1',
    name: 'Alpha WiFi',
    slug: 'alpha-wifi',
    billingExempt: false,
    maxRouters: 5,
    routerCount: 2,
    subscriptionStatus: 'ACTIVE',
    rawSubscriptionStatus: 'ACTIVE',
    trialEndsAt: null,
    subscriptionExpiresAt: '2026-07-01T00:00:00.000Z',
    graceEndsAt: null,
    expiryDate: '2026-07-01T00:00:00.000Z',
    totalPaymentVolume: 45000,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...overrides,
  }
}

function renderWithRuntime(transport: HttpTransport) {
  const runtime = createRuntime({
    transport,
    storage: { read: () => ({ token: 'test-token', userJson: null, lastVerifiedRaw: null }), write: () => {}, clear: () => {} },
    clock: { now: () => 1_700_000_000_000 },
  })
  return render(
    <RuntimeProvider runtime={runtime}>
      <PlatformOperatorsManagement />
    </RuntimeProvider>
  )
}

describe('PlatformOperatorsManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders operators table with name, slug, subscription status, router quota, and payment volume', async () => {
    renderWithRuntime(async () => ({ status: 200, data: { success: true, data: [makeOperator()] } }))

    expect(await screen.findByText('Alpha WiFi')).toBeInTheDocument()
    expect(screen.getByText('/p/alpha-wifi')).toBeInTheDocument()
    expect(screen.getByText('ACTIVE')).toBeInTheDocument()
    expect(screen.getByText('2 / 5')).toBeInTheDocument()
    expect(screen.getByText(/45,000/)).toBeInTheDocument()
  })

  it('supports toggling billingExempt, granting subscription days, updating maxRouters, and suspending/unsuspending', async () => {
    const requests: HttpTransportRequest[] = []
    renderWithRuntime(async (req) => {
      requests.push(req)
      if (req.url === '/platform/operators/op-1/billing-exempt') return { status: 200, data: { success: true, data: makeOperator({ billingExempt: true, subscriptionStatus: 'EXEMPT' }) } }
      if (req.url === '/platform/operators/op-1/grant-days') return { status: 200, data: { success: true, data: makeOperator({ subscriptionExpiresAt: '2026-07-31T00:00:00.000Z' }) } }
      if (req.url === '/platform/operators/op-1/max-routers') return { status: 200, data: { success: true, data: makeOperator({ maxRouters: 15 }) } }
      if (req.url === '/platform/operators/op-1/suspend') return { status: 200, data: { success: true, data: makeOperator({ subscriptionStatus: 'SUSPENDED', rawSubscriptionStatus: 'SUSPENDED' }) } }
      if (req.url === '/platform/operators/op-1/unsuspend') return { status: 200, data: { success: true, data: makeOperator({ subscriptionStatus: 'ACTIVE', rawSubscriptionStatus: 'ACTIVE' }) } }
      return { status: 200, data: { success: true, data: [makeOperator()] } }
    })

    await screen.findByText('Alpha WiFi')

    fireEvent.click(screen.getByRole('button', { name: /make exempt/i }))
    await waitFor(() => expect(screen.getByText('EXEMPT')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /grant days/i }))
    fireEvent.change(screen.getByLabelText(/subscription days/i), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: /apply days/i }))
    await waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ method: 'POST', url: '/platform/operators/op-1/grant-days', data: { days: 30 } })))

    fireEvent.click(screen.getByRole('button', { name: /edit cap/i }))
    fireEvent.change(screen.getByLabelText(/max routers/i), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: /save cap/i }))
    await waitFor(() => expect(screen.getByText('2 / 15')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /^suspend$/i }))
    await waitFor(() => expect(screen.getByText('SUSPENDED')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /unsuspend/i }))
    await waitFor(() => expect(screen.getByText('ACTIVE')).toBeInTheDocument())
  })
})
