import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import UsersManagement from './UsersManagement'
import type { HttpTransport, HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const mockUsers = [
  { id: 'user-1', phone: '+254712345678', email: 'john@example.com', role: 'CUSTOMER' as const, isActive: true, createdAt: '2026-01-15T10:00:00Z' },
  { id: 'user-2', phone: '+254798765432', email: 'jane@example.com', role: 'CUSTOMER' as const, isActive: false, createdAt: '2026-02-01T12:00:00Z' },
]

function renderWithRuntime(transport?: HttpTransport) {
  const defaultTransport: HttpTransport = async ({ url }) => {
    if (url === '/admin/users') return { status: 200, data: { success: true, data: { users: mockUsers, pagination: { page: 1, limit: 10, total: 2, pages: 1 } } } }
    return { status: 200, data: { success: true, data: [] } }
  }
  const runtime = createRuntime({
    transport: transport ?? defaultTransport,
    storage: { read: () => ({ token: 'test-token', userJson: null, lastVerifiedRaw: null }), write: () => {}, clear: () => {} },
    clock: { now: () => 1_700_000_000_000 },
  })
  return render(
    <RuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <UsersManagement />
      </MemoryRouter>
    </RuntimeProvider>
  )
}

describe('UsersManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('expands row inline to show sessions, MAC bindings, and account actions', async () => {
    renderWithRuntime()
    await waitFor(() => expect(screen.getByText('+254712345678')).toBeInTheDocument())
    fireEvent.click(screen.getByText('+254712345678'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /deactivate account/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /terminate active sessions/i })).toBeInTheDocument()
      expect(screen.getByText(/recent sessions \(0\)/i)).toBeInTheDocument()
      expect(screen.getByText(/bound mac addresses \(0\)/i)).toBeInTheDocument()
    })
  })

  it('terminates active sessions on clicking Terminate Active Sessions', async () => {
    const requests: HttpTransportRequest[] = []
    renderWithRuntime(async (req) => {
      requests.push(req)
      if (req.url === '/admin/users/user-1/terminate-sessions') {
        return { status: 200, data: { success: true, terminatedCount: 2, message: '2 active session(s) terminated successfully' } }
      }
      if (req.url === '/admin/users') return { status: 200, data: { success: true, data: { users: mockUsers, pagination: { page: 1, limit: 10, total: 2, pages: 1 } } } }
      return { status: 200, data: { success: true, data: [] } }
    })

    await waitFor(() => expect(screen.getByText('+254712345678')).toBeInTheDocument())
    fireEvent.click(screen.getByText('+254712345678'))
    fireEvent.click(await screen.findByRole('button', { name: /terminate active sessions/i }))

    await waitFor(() => {
      expect(requests).toContainEqual(expect.objectContaining({ method: 'POST', url: '/admin/users/user-1/terminate-sessions' }))
    })
  })

  it('toggles user active status and visibly updates the rendered table row', async () => {
    renderWithRuntime(async ({ url }) => {
      if (url === '/admin/users/user-1/toggle-active') {
        return { status: 200, data: { success: true, isActive: false, data: { ...mockUsers[0], isActive: false }, message: 'User deactivated successfully' } }
      }
      if (url === '/admin/users') return { status: 200, data: { success: true, data: { users: mockUsers, pagination: { page: 1, limit: 10, total: 2, pages: 1 } } } }
      return { status: 200, data: { success: true, data: [] } }
    })

    const phoneCell = await screen.findByText('+254712345678')
    const row = phoneCell.closest('tr')!
    expect(within(row).getByText('Active')).toBeInTheDocument()

    fireEvent.click(phoneCell)
    fireEvent.click(await screen.findByRole('button', { name: /deactivate account/i }))

    await waitFor(() => {
      expect(within(row).getByText('Inactive')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /^activate account$/i })).toBeInTheDocument()
  })

  it('fetches and displays session history and MAC bindings inline when expanding a row', async () => {
    renderWithRuntime(async ({ url }) => {
      if (url === '/admin/users/user-1/sessions') {
        return { status: 200, data: { success: true, data: [{ id: 'sess-1', userId: 'user-1', planId: 'plan-1', sessionToken: 'tok-1', status: 'ACTIVE', startTime: '2026-03-01T10:00:00Z', plan: { id: 'plan-1', name: 'Daily 24h Plan', price: 100, duration: 24, dataLimit: '5GB', speedLimit: '10Mbps', isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' } }] } }
      }
      if (url === '/admin/users/user-1/mac-bindings') {
        return { status: 200, data: { success: true, data: [{ macAddress: '00:11:22:33:44:55', lastSeen: '2026-03-01T10:00:00Z' }] } }
      }
      return { status: 200, data: { success: true, data: { users: mockUsers, pagination: { page: 1, limit: 10, total: 2, pages: 1 } } } }
    })

    await waitFor(() => expect(screen.getByText('+254712345678')).toBeInTheDocument())
    fireEvent.click(screen.getByText('+254712345678'))

    await waitFor(() => {
      expect(screen.getByText('Daily 24h Plan')).toBeInTheDocument()
      expect(screen.getByText('00:11:22:33:44:55')).toBeInTheDocument()
    })
  })

  it('surfaces real HttpError.message in error toasts on load and mutation failures', async () => {
    let failInitialLoad = true
    renderWithRuntime(async ({ url }) => {
      if (url === '/admin/users' && failInitialLoad) {
        failInitialLoad = false
        return { status: 500, data: { success: false, error: 'Users index unreachable' } }
      }
      if (url === '/admin/users') return { status: 200, data: { success: true, data: { users: mockUsers, pagination: { page: 1, limit: 10, total: 2, pages: 1 } } } }
      if (url === '/admin/users/user-1/sessions') return { status: 502, data: { success: false, error: 'Session history service down' } }
      if (url === '/admin/users/user-1/mac-bindings') return { status: 502, data: { success: false, error: 'MAC table unavailable' } }
      if (url === '/admin/users/user-1/terminate-sessions') return { status: 504, data: { success: false, error: 'Router API timeout' } }
      return { status: 403, data: { success: false, error: 'Cannot deactivate super admin' } }
    })

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Users index unreachable'))
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => expect(screen.getByText('+254712345678')).toBeInTheDocument())

    fireEvent.click(screen.getByText('+254712345678'))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Session history service down')
      expect(toast.error).toHaveBeenCalledWith('MAC table unavailable')
    })

    fireEvent.click(await screen.findByRole('button', { name: /terminate active sessions/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Router API timeout'))

    fireEvent.click(await screen.findByRole('button', { name: /deactivate account/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cannot deactivate super admin'))
  })
})
