import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import PlatformOperatorsManagement from './PlatformOperatorsManagement'
import type { PlatformOperator } from '../types'

const mockEndpoints = vi.hoisted(() => ({
  getPlatformOperators: vi.fn(),
  toggleOperatorBillingExempt: vi.fn(),
  grantOperatorSubscriptionDays: vi.fn(),
  updateOperatorMaxRouters: vi.fn(),
  suspendOperator: vi.fn(),
  unsuspendOperator: vi.fn(),
}))

vi.mock('../runtime', () => ({
  adminEndpoints: mockEndpoints,
}))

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

describe('PlatformOperatorsManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders operators table with name, slug, subscription status, router quota, and payment volume', async () => {
    const op = makeOperator()
    mockEndpoints.getPlatformOperators.mockResolvedValue([op])

    render(<PlatformOperatorsManagement />)

    expect(await screen.findByText('Alpha WiFi')).toBeInTheDocument()
    expect(screen.getByText('/p/alpha-wifi')).toBeInTheDocument()
    expect(screen.getByText('ACTIVE')).toBeInTheDocument()
    expect(screen.getByText('2 / 5')).toBeInTheDocument()
    expect(screen.getByText(/45,000/)).toBeInTheDocument()
  })

  it('supports toggling billingExempt, granting subscription days, updating maxRouters, and suspending/unsuspending', async () => {
    const op = makeOperator()
    mockEndpoints.getPlatformOperators.mockResolvedValue([op])
    mockEndpoints.toggleOperatorBillingExempt.mockResolvedValue(
      makeOperator({ billingExempt: true, subscriptionStatus: 'EXEMPT' })
    )
    mockEndpoints.grantOperatorSubscriptionDays.mockResolvedValue(
      makeOperator({ subscriptionExpiresAt: '2026-07-31T00:00:00.000Z' })
    )
    mockEndpoints.updateOperatorMaxRouters.mockResolvedValue(makeOperator({ maxRouters: 15 }))
    mockEndpoints.suspendOperator.mockResolvedValue(
      makeOperator({ subscriptionStatus: 'SUSPENDED', rawSubscriptionStatus: 'SUSPENDED' })
    )
    mockEndpoints.unsuspendOperator.mockResolvedValue(
      makeOperator({ subscriptionStatus: 'ACTIVE', rawSubscriptionStatus: 'ACTIVE' })
    )

    render(<PlatformOperatorsManagement />)

    await screen.findByText('Alpha WiFi')

    fireEvent.click(screen.getByRole('button', { name: /make exempt/i }))
    await waitFor(() => {
      expect(mockEndpoints.toggleOperatorBillingExempt).toHaveBeenCalledWith('op-1', true)
      expect(screen.getByText('EXEMPT')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /grant days/i }))
    const daysInput = screen.getByLabelText(/subscription days/i)
    fireEvent.change(daysInput, { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: /apply days/i }))
    await waitFor(() => {
      expect(mockEndpoints.grantOperatorSubscriptionDays).toHaveBeenCalledWith('op-1', 30)
    })

    fireEvent.click(screen.getByRole('button', { name: /edit cap/i }))
    const capInput = screen.getByLabelText(/max routers/i)
    fireEvent.change(capInput, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: /save cap/i }))
    await waitFor(() => {
      expect(mockEndpoints.updateOperatorMaxRouters).toHaveBeenCalledWith('op-1', 15)
      expect(screen.getByText('2 / 15')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /^suspend$/i }))
    await waitFor(() => {
      expect(mockEndpoints.suspendOperator).toHaveBeenCalledWith('op-1')
      expect(screen.getByText('SUSPENDED')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /unsuspend/i }))
    await waitFor(() => {
      expect(mockEndpoints.unsuspendOperator).toHaveBeenCalledWith('op-1')
      expect(screen.getByText('ACTIVE')).toBeInTheDocument()
    })
  })
})
