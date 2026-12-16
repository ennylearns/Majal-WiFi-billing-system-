import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import DashboardOverview from './DashboardOverview'
import type { HttpTransport } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'
import type { DashboardStats, HealthCheckResponse } from '../types'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const mockStats: DashboardStats = {
  totalUsers: 150,
  activeUsers: 45,
  totalRevenue: 25000,
  todayRevenue: 3500,
  activeSessions: 12,
  totalSessions: 320,
}

const healthyPayload: HealthCheckResponse = {
  postgres: { status: 'ok', message: 'Connected' },
  bachs: { status: 'ok', message: 'Configured' },
  wireguard: { status: 'ok', message: 'Interface active' },
}

function renderWithRuntime(transport: HttpTransport) {
  const runtime = createRuntime({
    transport,
    storage: {
      read: () => ({ token: 'test-token', userJson: null, lastVerifiedRaw: null }),
      write: () => {},
      clear: () => {},
    },
    clock: { now: () => 1_700_000_000_000 },
  })
  return render(
    <RuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <DashboardOverview stats={mockStats} />
      </MemoryRouter>
    </RuntimeProvider>
  )
}

describe('DashboardOverview Component - Infrastructure Status', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fetches health check on mount and renders live infrastructure rows with real status and message', async () => {
    renderWithRuntime(async ({ url }) =>
      url === '/admin/health'
        ? { status: 200, data: healthyPayload }
        : { status: 200, data: { success: true, data: { payments: [], pagination: { page: 1, limit: 5, total: 0, pages: 0 } } } }
    )

    await waitFor(() => {
      expect(screen.getByText('PostgreSQL Database')).toBeInTheDocument()
      expect(screen.getByText('Connected')).toBeInTheDocument()
      expect(screen.getByText('Configured')).toBeInTheDocument()
      expect(screen.getByText('Interface active')).toBeInTheDocument()
    })
    expect(screen.getByText('All Systems Operational')).toBeInTheDocument()
  })

  it('renders a loading state while health fetch is in flight', async () => {
    let resolveHealth!: (v: { status: number; data: HealthCheckResponse }) => void
    renderWithRuntime(({ url }) =>
      url === '/admin/health'
        ? new Promise((res) => { resolveHealth = res })
        : Promise.resolve({ status: 200, data: { success: true, data: { payments: [], pagination: { page: 1, limit: 5, total: 0, pages: 0 } } } })
    )

    expect(screen.getByText('Loading infrastructure status…')).toBeInTheDocument()
    resolveHealth({ status: 200, data: healthyPayload })
    await waitFor(() => {
      expect(screen.queryByText('Loading infrastructure status…')).not.toBeInTheDocument()
    })
  })

  it('renders error state for all services when health endpoint itself fails', async () => {
    renderWithRuntime(async ({ url }) =>
      url === '/admin/health'
        ? Promise.reject(new Error('Network Error'))
        : { status: 200, data: { success: true, data: { payments: [], pagination: { page: 1, limit: 5, total: 0, pages: 0 } } } }
    )

    await waitFor(() => {
      expect(screen.getAllByText('Failed to fetch status')).toHaveLength(3)
    })
    expect(screen.getAllByText('Error')).toHaveLength(3)
  })

  it('renders error status and message when a service check fails', async () => {
    renderWithRuntime(async ({ url }) =>
      url === '/admin/health'
        ? {
            status: 200,
            data: {
              postgres: { status: 'ok', message: 'Connected' },
              bachs: { status: 'error', message: 'BACHS_API_KEY is not set' },
              wireguard: { status: 'error', message: 'wg show failed: interface down' },
            },
          }
        : { status: 200, data: { success: true, data: { payments: [], pagination: { page: 1, limit: 5, total: 0, pages: 0 } } } }
    )

    await waitFor(() => {
      expect(screen.getByText('BACHS_API_KEY is not set')).toBeInTheDocument()
      expect(screen.getByText('wg show failed: interface down')).toBeInTheDocument()
    })
    expect(screen.getByText('System Issues Detected')).toBeInTheDocument()
    expect(screen.getAllByText('Error')).toHaveLength(2)
  })

  it('renders recent transactions directly from PaginatedList items', async () => {
    renderWithRuntime(async ({ url, params }) => {
      if (url === '/admin/health') return { status: 200, data: healthyPayload }
      expect(params).toEqual({ limit: 5, page: 1 })
      return {
        status: 200,
        data: {
          success: true,
          data: {
            payments: [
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
                user: { id: 'user-1', phone: '+2348000000001', role: 'CUSTOMER', isActive: true, createdAt: '2026-01-01' },
                plan: { id: 'plan-1', name: 'Weekly Unlimited', price: 1500, duration: 168, dataLimit: 'Unlimited', speedLimit: '20Mbps', isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
              },
            ],
            pagination: { page: 1, limit: 5, total: 1, pages: 1 },
          },
        },
      }
    })

    await waitFor(() => {
      expect(screen.getByText('+2348000000001')).toBeInTheDocument()
    })
    expect(screen.getByText('Weekly Unlimited')).toBeInTheDocument()
    expect(screen.getByText('REF-099')).toBeInTheDocument()
  })

  it('surfaces HttpError.message in error toasts when loading payments or health fails', async () => {
    renderWithRuntime(async ({ url }) =>
      url === '/admin/health'
        ? { status: 503, data: { success: false, error: 'Health probe unavailable' } }
        : { status: 502, data: { success: false, error: 'Payments ledger unreachable' } }
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Health probe unavailable')
      expect(toast.error).toHaveBeenCalledWith('Payments ledger unreachable')
    })
    expect(screen.getByText('Failed to load recent transactions.')).toBeInTheDocument()
    expect(screen.getAllByText('Failed to fetch status')).toHaveLength(3)
  })
})
