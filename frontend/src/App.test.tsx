import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import App from './App'
import { adminEndpoints, HttpError } from './modules/http'

vi.mock('./modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./modules/http')>()
  return {
    ...actual,
    adminEndpoints: {
      login: vi.fn(),
      getProfile: vi.fn(),
      getDashboardStats: vi.fn(),
      getPayments: vi.fn().mockResolvedValue({
        items: [],
        pagination: { page: 1, limit: 5, total: 0, pages: 0 },
      }),
      getHealth: vi.fn().mockResolvedValue({
        postgres: { status: 'ok', message: 'Connected' },
        bachs: { status: 'ok', message: 'Configured' },
        wireguard: { status: 'ok', message: 'Interface active' },
      }),
    },
  }
})

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('Admin Login Navigation Loop', () => {
  let store: Record<string, string> = {}

  beforeEach(() => {
    vi.clearAllMocks()
    store = {}
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn((key: string) => store[key] || null),
        setItem: vi.fn((key: string, val: string) => {
          store[key] = val
        }),
        removeItem: vi.fn((key: string) => {
          delete store[key]
        }),
        clear: vi.fn(() => {
          store = {}
        }),
      },
      writable: true,
      configurable: true,
    })
  })

  it('successfully transitions from login to admin dashboard without infinite redirect loop', async () => {
    vi.mocked(adminEndpoints.login).mockResolvedValueOnce({
      token: 'test-token',
      user: {
        id: 'user-1',
        phone: '1234567890',
        email: 'admin@majalisp.com',
        firstName: 'Admin',
        lastName: 'User',
        role: 'ADMIN',
        isActive: true,
        createdAt: '2026-01-01',
      },
    })
    vi.mocked(adminEndpoints.getDashboardStats).mockResolvedValue({
      totalRevenue: 1000,
      todayRevenue: 100,
      activeSessions: 5,
      totalSessions: 20,
      totalUsers: 10,
      activeUsers: 8,
    })

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <App />
      </MemoryRouter>
    )

    const emailInput = screen.getByLabelText(/^email$/i)
    const passwordInput = screen.getByLabelText(/password/i)
    const submitButton = screen.getByRole('button', { name: /sign in/i })

    fireEvent.change(emailInput, { target: { value: 'admin@majalisp.com' } })
    fireEvent.change(passwordInput, { target: { value: 'admin123' } })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByText(/Majal ISP/i)).toBeInTheDocument()
    })
  })

  it('displays backend error inline without reloading when login fails with HttpError', async () => {
    vi.mocked(adminEndpoints.login).mockRejectedValueOnce(
      new HttpError({ status: 401, message: 'Invalid admin credentials' })
    )

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <App />
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'admin@majalisp.com' },
    })
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'wrong-pass' },
    })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(screen.getByText('Invalid admin credentials')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith('Invalid admin credentials')
  })

  it('redirects unauthenticated user accessing /admin to /admin/login', async () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
    })
  })

  it('clears auth storage and redirects to /admin/login when stale profile check returns 401 HttpError', async () => {
    store['auth_token'] = 'expired-token'
    store['user'] = JSON.stringify({
      id: 'user-1',
      email: 'admin@majalisp.com',
      role: 'ADMIN',
      firstName: 'Admin',
    })
    store['last_token_verified'] = '0'

    vi.mocked(adminEndpoints.getProfile).mockRejectedValueOnce(
      new HttpError({ status: 401, message: 'Token expired' })
    )

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
    })
    expect(store['auth_token']).toBeUndefined()
    expect(store['user']).toBeUndefined()
    expect(store['last_token_verified']).toBeUndefined()
  })

  it('redirects authenticated user accessing /admin/login to /admin', async () => {
    store['auth_token'] = 'existing-token'
    store['user'] = JSON.stringify({
      id: 'user-1',
      email: 'admin@majalisp.com',
      role: 'ADMIN',
      firstName: 'Admin',
    })
    store['last_token_verified'] = Date.now().toString()

    vi.mocked(adminEndpoints.getDashboardStats).mockResolvedValue({
      totalRevenue: 1000,
      todayRevenue: 100,
      activeSessions: 5,
      totalSessions: 20,
      totalUsers: 10,
      activeUsers: 8,
    })

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText(/Majal ISP/i)).toBeInTheDocument()
    })
  })

  it('surfaces HttpError.message in toast when loading dashboard stats fails', async () => {
    store['auth_token'] = 'existing-token'
    store['user'] = JSON.stringify({
      id: 'user-1',
      email: 'admin@majalisp.com',
      role: 'ADMIN',
      firstName: 'Admin',
    })
    store['last_token_verified'] = Date.now().toString()

    vi.mocked(adminEndpoints.getDashboardStats).mockRejectedValueOnce(
      new HttpError({ status: 500, message: 'Database unavailable' })
    )

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <App />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Database unavailable')
    })
  })
})
