import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import SessionsManagement from './SessionsManagement'
import { adminEndpoints, HttpError } from '../modules/http'

vi.mock('../modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/http')>()
  return {
    ...actual,
    adminEndpoints: {
      getSessions: vi.fn(),
      terminateSession: vi.fn(),
    },
  }
})

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('SessionsManagement Component', () => {
  const mockSessions = [
    {
      id: 'sess-1',
      userId: 'user-1',
      planId: 'plan-1',
      sessionToken: 'tok-1',
      ipAddress: '10.250.0.10',
      macAddress: 'AA:BB:CC:DD:EE:FF',
      status: 'ACTIVE' as const,
      startTime: '2026-03-01T10:00:00Z',
      dataUsed: 1024 * 1024 * 12,
      user: {
        id: 'user-1',
        phone: '+2348000000001',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: 'CUSTOMER' as const,
        isActive: true,
        createdAt: '2026-01-01',
      },
      plan: {
        id: 'plan-1',
        name: 'Daily 24h Plan',
        price: 100,
        duration: 24,
        dataLimit: '5GB',
        speedLimit: '10Mbps',
        isActive: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminEndpoints.getSessions).mockResolvedValue({
      items: mockSessions,
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    })
  })

  it('renders sessions from unwrapped PaginatedList and disconnects active session', async () => {
    vi.mocked(adminEndpoints.terminateSession).mockResolvedValueOnce({
      message: 'Session terminated successfully',
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(
      <MemoryRouter>
        <SessionsManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /disconnect/i }))

    await waitFor(() => {
      expect(adminEndpoints.terminateSession).toHaveBeenCalledWith('sess-1')
    })
    expect(toast.success).toHaveBeenCalledWith('Session disconnected')
    confirmSpy.mockRestore()
  })

  it('surfaces HttpError.message in error toast when loading sessions fails', async () => {
    vi.mocked(adminEndpoints.getSessions).mockRejectedValueOnce(
      new HttpError({ status: 500, message: 'Sessions query timed out' })
    )

    render(
      <MemoryRouter>
        <SessionsManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Sessions query timed out')
    })
  })

  it('surfaces HttpError.message in error toast when disconnecting a session fails', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(adminEndpoints.terminateSession).mockRejectedValueOnce(
      new HttpError({ status: 502, message: 'MikroTik router unreachable' })
    )

    render(
      <MemoryRouter>
        <SessionsManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /disconnect/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('MikroTik router unreachable')
    })
    confirmSpy.mockRestore()
  })
})
