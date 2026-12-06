import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import DashboardOverview from './DashboardOverview'
import { adminEndpoints, HttpError } from '../modules/http'
import type { DashboardStats } from '../types'

vi.mock('../modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/http')>()
  return {
    ...actual,
    adminEndpoints: {
      getPayments: vi.fn(),
      getHealth: vi.fn(),
    },
  }
})

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('DashboardOverview Component - Infrastructure Status', () => {
  const mockStats: DashboardStats = {
    totalUsers: 150,
    activeUsers: 45,
    totalRevenue: 25000,
    todayRevenue: 3500,
    activeSessions: 12,
    totalSessions: 320,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminEndpoints.getPayments).mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 5, total: 0, pages: 0 },
    })
  })

  it('fetches health check on mount and renders live infrastructure rows with real status and message', async () => {
    vi.mocked(adminEndpoints.getHealth).mockResolvedValueOnce({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    expect(adminEndpoints.getHealth).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(screen.getByText('PostgreSQL Database')).toBeInTheDocument()
      expect(screen.getByText('Bachs')).toBeInTheDocument()
      expect(screen.getByText('WireGuard')).toBeInTheDocument()
    })

    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('Configured')).toBeInTheDocument()
    expect(screen.getByText('Interface active')).toBeInTheDocument()

    const onlineBadges = screen.getAllByText('Online')
    expect(onlineBadges.length).toBeGreaterThanOrEqual(3)

    expect(screen.getByText('All Systems Operational')).toBeInTheDocument()

    expect(screen.queryByText('RouterOS Core Gateway')).not.toBeInTheDocument()
    expect(screen.queryByText(/Latency: 4ms/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Replica lag 0s/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Paystack Payment Webhooks/)).not.toBeInTheDocument()
    expect(screen.queryByText(/99.98% delivery rate/)).not.toBeInTheDocument()
    expect(screen.queryByText('Active Access Gateways')).not.toBeInTheDocument()
  })

  it('renders a loading state while health fetch is in flight', async () => {
    let resolveHealth!: (v: any) => void
    vi.mocked(adminEndpoints.getHealth).mockReturnValueOnce(
      new Promise(res => { resolveHealth = res })
    )

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    expect(screen.getByText('Loading infrastructure status…')).toBeInTheDocument()

    resolveHealth({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })

    await waitFor(() => {
      expect(screen.queryByText('Loading infrastructure status…')).not.toBeInTheDocument()
    })
  })

  it('renders error state for all services when health endpoint itself fails', async () => {
    vi.mocked(adminEndpoints.getHealth).mockRejectedValueOnce(new Error('Network Error'))

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('PostgreSQL Database')).toBeInTheDocument()
    })

    const errorMessages = screen.getAllByText('Failed to fetch status')
    expect(errorMessages.length).toBe(3)

    const errorBadges = screen.getAllByText('Error')
    expect(errorBadges).toHaveLength(3)
  })

  it('does not render KPI trend badges', () => {
    vi.mocked(adminEndpoints.getHealth).mockResolvedValueOnce({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    expect(screen.queryByText('+12% this week')).not.toBeInTheDocument()
    expect(screen.queryByText('+8% vs last month')).not.toBeInTheDocument()
  })

  it('does not render Export Log, Issue Voucher, or Filter buttons', () => {
    vi.mocked(adminEndpoints.getHealth).mockResolvedValueOnce({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    expect(screen.queryByText('Export Log')).not.toBeInTheDocument()
    expect(screen.queryByText('Issue Voucher')).not.toBeInTheDocument()
    expect(screen.queryByText('Filter')).not.toBeInTheDocument()
  })

  it('renders error status and message when a service check fails', async () => {
    vi.mocked(adminEndpoints.getHealth).mockResolvedValueOnce({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'error', message: 'BACHS_API_KEY is not set' },
      wireguard: { status: 'error', message: 'wg show failed: interface down' },
    })

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('PostgreSQL Database')).toBeInTheDocument()
      expect(screen.getByText('Bachs')).toBeInTheDocument()
      expect(screen.getByText('WireGuard')).toBeInTheDocument()
    })

    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('BACHS_API_KEY is not set')).toBeInTheDocument()
    expect(screen.getByText('wg show failed: interface down')).toBeInTheDocument()

    expect(screen.getByText('System Issues Detected')).toBeInTheDocument()
    const errorBadges = screen.getAllByText('Error')
    expect(errorBadges).toHaveLength(2)
  })

  it('renders recent transactions directly from PaginatedList items', async () => {
    vi.mocked(adminEndpoints.getHealth).mockResolvedValueOnce({
      postgres: { status: 'ok', message: 'Connected' },
      bachs: { status: 'ok', message: 'Configured' },
      wireguard: { status: 'ok', message: 'Interface active' },
    })
    vi.mocked(adminEndpoints.getPayments).mockResolvedValueOnce({
      items: [
        {
          id: 'pay-99',
          userId: 'user-1',
          planId: 'plan-1',
          amount: 1500,
          paymentReference: 'REF-099',
          status: 'COMPLETED',
          paymentMethod: 'PAYSTACK',
          createdAt: '2026-03-01T10:00:00Z',
          updatedAt: '2026-03-01T10:00:00Z',
          user: {
            id: 'user-1',
            phone: '+2348000000001',
            firstName: 'Ada',
            lastName: 'Lovelace',
            role: 'CUSTOMER',
            isActive: true,
            createdAt: '2026-01-01',
          },
          plan: {
            id: 'plan-1',
            name: 'Weekly Unlimited',
            price: 1500,
            duration: 168,
            dataLimit: 'Unlimited',
            speedLimit: '20Mbps',
            isActive: true,
            createdAt: '2026-01-01',
            updatedAt: '2026-01-01',
          },
        },
      ],
      pagination: { page: 1, limit: 5, total: 1, pages: 1 },
    })

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    })
    expect(screen.getByText('Weekly Unlimited')).toBeInTheDocument()
    expect(screen.getByText('REF-099')).toBeInTheDocument()
    expect(adminEndpoints.getPayments).toHaveBeenCalledWith({ limit: 5, page: 1 })
  })

  it('surfaces HttpError.message in error toasts when loading payments or health fails', async () => {
    vi.mocked(adminEndpoints.getHealth).mockRejectedValueOnce(
      new HttpError({ status: 503, message: 'Health probe unavailable' })
    )
    vi.mocked(adminEndpoints.getPayments).mockRejectedValueOnce(
      new HttpError({ status: 502, message: 'Payments ledger unreachable' })
    )

    render(
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Health probe unavailable')
      expect(toast.error).toHaveBeenCalledWith('Payments ledger unreachable')
    })

    expect(screen.getByText('Failed to load recent transactions.')).toBeInTheDocument()
    expect(screen.getAllByText('Failed to fetch status')).toHaveLength(3)
  })
})
