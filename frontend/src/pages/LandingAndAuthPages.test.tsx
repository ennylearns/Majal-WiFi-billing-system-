import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import App from '../App'
import type { AdminAuthModule, AdminAuthSnapshot } from '../modules/admin-auth'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('./CustomerPortal', () => ({
  default: () => <div data-testid="customer-portal-mock">Customer Portal</div>,
}))

vi.mock('./AdminDashboard', () => ({
  default: () => <div data-testid="admin-dashboard-mock">Admin Dashboard</div>,
}))

function createMockAuthModule(overrides: Partial<AdminAuthModule> = {}): AdminAuthModule {
  let snapshot: AdminAuthSnapshot = {
    user: null,
    loading: false,
    isAuthenticated: false,
    isAdmin: false,
  }
  const listeners = new Set<() => void>()

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    initialize: vi.fn(async () => {}),
    login: vi.fn(async () => ({ success: true })),
    signup: vi.fn(async () => {
      snapshot = {
        user: {
          id: 'u-1',
          email: 'owner@isp.ng',
          phone: '+2348012345678',
          role: 'OPERATOR',
          operatorId: 'op-1',
          isActive: true,
          createdAt: '2026-06-01T00:00:00.000Z',
        },
        loading: false,
        isAuthenticated: true,
        isAdmin: true,
      }
      for (const l of listeners) l()
      return { success: true }
    }),
    forgotPassword: vi.fn(async () => ({
      success: true,
      message: 'If an account exists for that email, a password reset link has been sent.',
    })),
    resetPassword: vi.fn(async () => ({
      success: true,
      message: 'Password reset successful',
    })),
    logout: vi.fn(),
    getToken: () => null,
    handleUnauthorized: vi.fn(),
    ...overrides,
  }
}

describe('SaaS Landing Page & Self-Serve Auth Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders SaaS landing page at / when ?router= is absent', () => {
    const authModule = createMockAuthModule()
    render(
      <MemoryRouter initialEntries={['/']}>
        <App authModule={authModule} />
      </MemoryRouter>
    )

    expect(screen.queryByTestId('customer-portal-mock')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /run a wifi business without the headache/i })).toBeInTheDocument()
    expect(screen.getAllByText(/8,000/)[0]).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /start 7-day free trial/i })[0]).toHaveAttribute(
      'href',
      '/signup'
    )
    expect(screen.getAllByRole('link', { name: /sign in/i })[0]).toHaveAttribute('href', '/admin/login')
  })

  it('renders CustomerPortal at / when ?router= query parameter is present', () => {
    const authModule = createMockAuthModule()
    render(
      <MemoryRouter initialEntries={['/?router=router-1&mac=AA:BB:CC:DD:EE:FF']}>
        <App authModule={authModule} />
      </MemoryRouter>
    )

    expect(screen.getByTestId('customer-portal-mock')).toBeInTheDocument()
  })

  it('submits /signup form through admin-auth and navigates to /admin', async () => {
    const authModule = createMockAuthModule()
    render(
      <MemoryRouter initialEntries={['/signup']}>
        <App authModule={authModule} />
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/business name/i), {
      target: { value: 'Campus Net' },
    })
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'owner@campus.ng' },
    })
    fireEvent.change(screen.getByLabelText(/phone/i), {
      target: { value: '+2348012345678' },
    })
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: 'password123' },
    })

    fireEvent.click(screen.getByRole('button', { name: /start 7-day free trial/i }))

    await waitFor(() => {
      expect(authModule.signup).toHaveBeenCalledWith({
        businessName: 'Campus Net',
        email: 'owner@campus.ng',
        phone: '+2348012345678',
        password: 'password123',
      })
      expect(screen.getByTestId('admin-dashboard-mock')).toBeInTheDocument()
    })
  })

  it('submits /forgot-password form through admin-auth and shows confirmation', async () => {
    const authModule = createMockAuthModule()
    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <App authModule={authModule} />
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'owner@campus.ng' },
    })
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }))

    await waitFor(() => {
      expect(authModule.forgotPassword).toHaveBeenCalledWith('owner@campus.ng')
      expect(
        screen.getByText(/if an account exists for that email, a password reset link has been sent/i)
      ).toBeInTheDocument()
    })
  })

  it('submits /reset-password?token=... form through admin-auth', async () => {
    const authModule = createMockAuthModule()
    render(
      <MemoryRouter initialEntries={['/reset-password?token=reset-token-123']}>
        <App authModule={authModule} />
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/^new password$/i), {
      target: { value: 'newSecret123' },
    })
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'newSecret123' },
    })
    fireEvent.click(screen.getByRole('button', { name: /reset password/i }))

    await waitFor(() => {
      expect(authModule.resetPassword).toHaveBeenCalledWith('reset-token-123', 'newSecret123')
      expect(screen.getByText(/password reset successful/i)).toBeInTheDocument()
    })
  })
})
