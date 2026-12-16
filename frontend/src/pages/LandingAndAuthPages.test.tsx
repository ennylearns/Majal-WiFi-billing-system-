import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import App from '../App'
import { AuthProvider } from '../hooks/useAuth'
import type { AdminAuthStorage, AdminAuthStorageRecord } from '../modules/admin-auth'
import type { HttpTransport, HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'
import ForgotPassword from './ForgotPassword'
import OperatorSignup from './OperatorSignup'
import ResetPassword from './ResetPassword'

const NOW_MS = 1_700_000_000_000

function createFakeStorage(): AdminAuthStorage {
  let current: AdminAuthStorageRecord = {
    token: null,
    userJson: null,
    lastVerifiedRaw: null,
  }
  return {
    read: () => ({ ...current }),
    write: (next) => {
      current = {
        token: next.token,
        userJson: next.userJson,
        lastVerifiedRaw: next.lastVerifiedRaw,
      }
    },
    clear: () => {
      current = { token: null, userJson: null, lastVerifiedRaw: null }
    },
  }
}

function createTestRuntime(transport: HttpTransport) {
  return createRuntime({
    transport,
    storage: createFakeStorage(),
    clock: { now: () => NOW_MS },
  })
}

function renderAuthRoute(initialEntry: string, transport: HttpTransport) {
  const runtime = createTestRuntime(transport)
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <RuntimeProvider runtime={runtime}>
        <AuthProvider>
          <Routes>
            <Route path="/signup" element={<OperatorSignup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/admin" element={<div>Admin Dashboard</div>} />
          </Routes>
        </AuthProvider>
      </RuntimeProvider>
    </MemoryRouter>
  )
}

describe('SaaS Landing Page & Self-Serve Auth Routes', () => {
  it('renders SaaS landing page at / when ?router= is absent', () => {
    const runtime = createTestRuntime(async () => ({
      status: 404,
      data: { error: 'Not found' },
    }))

    render(
      <MemoryRouter initialEntries={['/']}>
        <App runtime={runtime} />
      </MemoryRouter>
    )

    expect(
      screen.getByRole('heading', { name: /run a wifi business without the headache/i })
    ).toBeInTheDocument()
    expect(screen.getAllByText(/8,000/)[0]).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /start 7-day free trial/i })[0]).toHaveAttribute(
      'href',
      '/signup'
    )
    expect(screen.getAllByRole('link', { name: /sign in/i })[0]).toHaveAttribute(
      'href',
      '/admin/login'
    )
  })

  it('renders CustomerPortal at / when ?router= query parameter is present', async () => {
    const runtime = createTestRuntime(async ({ url }) => {
      if (url === '/public/portal') {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              operator: null,
              routers: [{ id: 'router-1', name: 'Westlands Hub #02', location: 'Westlands Hub #02' }],
              plans: [],
            },
          },
        }
      }
      if (url === '/public/routers') {
        return {
          status: 200,
          data: {
            success: true,
            data: [{ id: 'router-1', name: 'Westlands Hub #02', location: 'Westlands Hub #02' }],
          },
        }
      }
      if (url.startsWith('/public/plans')) {
        return { status: 200, data: { success: true, data: [] } }
      }
      if (url.startsWith('/public/trial/status')) {
        return {
          status: 200,
          data: { success: true, data: { status: 'ELIGIBLE', isEligible: true, inCooldown: false } },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    render(
      <MemoryRouter initialEntries={['/?router=router-1&mac=AA:BB:CC:DD:EE:FF']}>
        <App runtime={runtime} />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Westlands Hub #02')).toBeInTheDocument()
    })
  })

  it('submits /signup form through admin-auth and navigates to /admin', async () => {
    const requests: HttpTransportRequest[] = []
    renderAuthRoute('/signup', async (request) => {
      requests.push(request)
      if (request.method === 'POST' && request.url === '/auth/operator/signup') {
        return {
          status: 201,
          data: {
            success: true,
            data: {
              token: 'operator-token',
              user: {
                id: 'u-1',
                email: 'owner@campus.ng',
                phone: '+2348012345678',
                role: 'OPERATOR',
                operatorId: 'op-1',
                isActive: true,
                createdAt: '2026-06-01T00:00:00.000Z',
              },
            },
          },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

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
      expect(screen.getByText('Admin Dashboard')).toBeInTheDocument()
    })
    expect(requests).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        url: '/auth/operator/signup',
        data: {
          businessName: 'Campus Net',
          email: 'owner@campus.ng',
          phone: '+2348012345678',
          password: 'password123',
        },
      })
    )
  })

  it('submits /forgot-password form through admin-auth and shows confirmation', async () => {
    const requests: HttpTransportRequest[] = []
    renderAuthRoute('/forgot-password', async (request) => {
      requests.push(request)
      if (request.method === 'POST' && request.url === '/auth/forgot-password') {
        return {
          status: 200,
          data: {
            success: true,
            message: 'If an account exists for that email, a password reset link has been sent.',
          },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'owner@campus.ng' },
    })
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/if an account exists for that email, a password reset link has been sent/i)
      ).toBeInTheDocument()
    })
    expect(requests).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        url: '/auth/forgot-password',
        data: { email: 'owner@campus.ng' },
      })
    )
  })

  it('submits /reset-password?token=... form through admin-auth', async () => {
    const requests: HttpTransportRequest[] = []
    renderAuthRoute('/reset-password?token=reset-token-123', async (request) => {
      requests.push(request)
      if (request.method === 'POST' && request.url === '/auth/reset-password') {
        return {
          status: 200,
          data: {
            success: true,
            message: 'Password reset successful',
          },
        }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    fireEvent.change(screen.getByLabelText(/^new password$/i), {
      target: { value: 'newSecret123' },
    })
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'newSecret123' },
    })
    fireEvent.click(screen.getByRole('button', { name: /reset password/i }))

    await waitFor(() => {
      expect(screen.getByText(/password reset successful/i)).toBeInTheDocument()
    })
    expect(requests).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        url: '/auth/reset-password',
        data: { token: 'reset-token-123', password: 'newSecret123' },
      })
    )
  })
})
