import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import UsersManagement from './UsersManagement'
import { adminEndpoints, HttpError } from '../modules/http'

vi.mock('../modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/http')>()
  return {
    ...actual,
    adminEndpoints: {
      getUsers: vi.fn(),
      getUserSessions: vi.fn(),
      terminateUserSessions: vi.fn(),
      toggleUserActive: vi.fn(),
      getUserMacBindings: vi.fn(),
    },
  }
})

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('UsersManagement Component', () => {
  const mockUsers = [
    {
      id: 'user-1',
      phone: '+254712345678',
      email: 'john@example.com',
      firstName: 'John',
      lastName: 'Doe',
      role: 'CUSTOMER' as const,
      isActive: true,
      createdAt: '2026-01-15T10:00:00Z',
    },
    {
      id: 'user-2',
      phone: '+254798765432',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Smith',
      role: 'CUSTOMER' as const,
      isActive: false,
      createdAt: '2026-02-01T12:00:00Z',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminEndpoints.getUsers).mockResolvedValue({
      items: mockUsers,
      pagination: { page: 1, limit: 10, total: 2, pages: 1 },
    })
    vi.mocked(adminEndpoints.getUserSessions).mockResolvedValue([])
    vi.mocked(adminEndpoints.getUserMacBindings).mockResolvedValue([])
  })

  it('removes Export Users and Filters buttons', async () => {
    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    expect(screen.queryByText(/Export Users/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Filters$/i)).not.toBeInTheDocument()
  })

  it('expands row inline to show sessions, MAC bindings, and account actions', async () => {
    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('John Doe'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /deactivate account/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /terminate active sessions/i })).toBeInTheDocument()
      expect(screen.getByText(/recent sessions \(0\)/i)).toBeInTheDocument()
      expect(screen.getByText(/bound mac addresses \(0\)/i)).toBeInTheDocument()
    })
  })

  it('terminates active sessions on clicking Terminate Active Sessions', async () => {
    vi.mocked(adminEndpoints.terminateUserSessions).mockResolvedValueOnce({
      terminatedCount: 2,
      message: '2 active session(s) terminated successfully',
    })

    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('John Doe'))

    const terminateBtn = await screen.findByRole('button', { name: /terminate active sessions/i })
    fireEvent.click(terminateBtn)

    await waitFor(() => {
      expect(adminEndpoints.terminateUserSessions).toHaveBeenCalledWith('user-1')
    })
  })

  it('toggles user active status and updates row without full reload', async () => {
    vi.mocked(adminEndpoints.toggleUserActive).mockResolvedValueOnce({
      isActive: false,
      user: {
        ...mockUsers[0],
        isActive: false,
      },
      message: 'User deactivated successfully',
    })

    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('John Doe'))

    const toggleBtn = await screen.findByRole('button', { name: /deactivate account/i })
    fireEvent.click(toggleBtn)

    await waitFor(() => {
      expect(adminEndpoints.toggleUserActive).toHaveBeenCalledWith('user-1')
    })
  })

  it('fetches and displays session history inline when expanding a row', async () => {
    vi.mocked(adminEndpoints.getUserSessions).mockResolvedValueOnce([
      {
        id: 'sess-1',
        userId: 'user-1',
        planId: 'plan-1',
        sessionToken: 'tok-1',
        status: 'ACTIVE',
        startTime: '2026-03-01T10:00:00Z',
        dataUsed: 1024,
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
    ])

    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('John Doe'))

    await waitFor(() => {
      expect(adminEndpoints.getUserSessions).toHaveBeenCalledWith('user-1')
      expect(screen.getByText('Daily 24h Plan')).toBeInTheDocument()
    })
  })

  it('fetches and displays MAC bindings inline when expanding a row', async () => {
    vi.mocked(adminEndpoints.getUserMacBindings).mockResolvedValueOnce([
      {
        macAddress: '00:11:22:33:44:55',
        lastSeen: '2026-03-01T10:00:00Z',
      },
    ])

    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('John Doe'))

    await waitFor(() => {
      expect(adminEndpoints.getUserMacBindings).toHaveBeenCalledWith('user-1')
      expect(screen.getByText('00:11:22:33:44:55')).toBeInTheDocument()
    })
  })

  it('surfaces real HttpError.message in error toasts on load and mutation failures', async () => {
    vi.mocked(adminEndpoints.getUsers).mockRejectedValueOnce(
      new HttpError({ status: 500, message: 'Users index unreachable' })
    )

    render(
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Users index unreachable')
    })

    vi.mocked(adminEndpoints.getUsers).mockResolvedValueOnce({
      items: mockUsers,
      pagination: { page: 1, limit: 10, total: 2, pages: 1 },
    })

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

    await waitFor(() => {
      expect(screen.getByText('John Doe')).toBeInTheDocument()
    })

    vi.mocked(adminEndpoints.getUserSessions).mockRejectedValueOnce(
      new HttpError({ status: 502, message: 'Session history service down' })
    )
    vi.mocked(adminEndpoints.getUserMacBindings).mockRejectedValueOnce(
      new HttpError({ status: 502, message: 'MAC table unavailable' })
    )

    fireEvent.click(screen.getByText('John Doe'))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Session history service down')
      expect(toast.error).toHaveBeenCalledWith('MAC table unavailable')
    })

    vi.mocked(adminEndpoints.terminateUserSessions).mockRejectedValueOnce(
      new HttpError({ status: 504, message: 'Router API timeout' })
    )
    fireEvent.click(await screen.findByRole('button', { name: /terminate active sessions/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Router API timeout')
    })

    vi.mocked(adminEndpoints.toggleUserActive).mockRejectedValueOnce(
      new HttpError({ status: 403, message: 'Cannot deactivate super admin' })
    )
    fireEvent.click(await screen.findByRole('button', { name: /deactivate account/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Cannot deactivate super admin')
    })
  })
})
