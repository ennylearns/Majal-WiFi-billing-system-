import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import PaymentsManagement from './PaymentsManagement'
import type { HttpTransport } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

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
        <PaymentsManagement />
      </MemoryRouter>
    </RuntimeProvider>
  )
}

describe('PaymentsManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders KPI cards and payment rows from response totals', async () => {
    renderWithRuntime(async () => ({
      status: 200,
      data: {
        success: true,
        data: {
          payments: [
            {
              id: 'pay-1',
              userId: 'usr-1',
              planId: 'plan-1',
              amount: 500,
              status: 'COMPLETED',
              paymentMethod: 'PAYSTACK',
              createdAt: '2026-02-01T10:00:00Z',
              updatedAt: '2026-02-01T10:00:00Z',
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, pages: 1 },
          totals: { revenue: 15000, count: 25, pending: 3, failed: 2 },
        },
      },
    }))

    await waitFor(() => {
      expect(screen.getByText('25')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
      expect(screen.getByText('2')).toBeInTheDocument()
    })
    expect(screen.getByText(/15,000/)).toBeInTheDocument()
  })

  it('surfaces HttpError.message in error toast when loading payments fails', async () => {
    renderWithRuntime(async () => ({
      status: 502,
      data: { success: false, error: 'Payment gateway query failed' },
    }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Payment gateway query failed')
    })
  })
})
