import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import AdminLogin from './AdminLogin'
import { AuthProvider } from '../hooks/useAuth'
import type { AdminAuthStorage, AdminAuthStorageRecord } from '../modules/admin-auth'
import type { HttpTransport } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'

const NOW_MS = 1_700_000_000_000

function createFakeStorage(initial: Partial<AdminAuthStorageRecord> = {}): AdminAuthStorage {
  let current: AdminAuthStorageRecord = {
    token: initial.token ?? null,
    userJson: initial.userJson ?? null,
    lastVerifiedRaw: initial.lastVerifiedRaw ?? null,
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

function renderWithRuntime({
  transport = async () => ({ status: 404, data: { error: 'Not found' } }),
  storage = createFakeStorage(),
  initialEntries = ['/admin/login'],
}: {
  transport?: HttpTransport
  storage?: AdminAuthStorage
  initialEntries?: string[]
} = {}) {
  const runtime = createRuntime({
    transport,
    storage,
    clock: { now: () => NOW_MS },
  })

  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <RuntimeProvider runtime={runtime}>
        <AuthProvider>
          <Routes>
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin" element={<div>Admin Redirect Target</div>} />
          </Routes>
        </AuthProvider>
      </RuntimeProvider>
    </MemoryRouter>
  )
}

describe('AdminLogin Component', () => {
  it('renders admin sign-in heading, brand mark, inputs, submit button, and portal link', () => {
    renderWithRuntime()

    expect(screen.getByText('MAJAL')).toBeInTheDocument()
    expect(screen.getByText('ISP')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /admin sign in/i })).toBeInTheDocument()
    expect(screen.getByText(/enter your operator credentials to continue/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^email$/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to customer portal/i })).toHaveAttribute('href', '/')
    expect(screen.queryByText(/admin123/i)).not.toBeInTheDocument()
  })

  it('toggles password visibility', () => {
    renderWithRuntime()

    const passwordInput = screen.getByLabelText(/password/i) as HTMLInputElement
    expect(passwordInput.type).toBe('password')

    const toggleBtn = screen.getByLabelText(/toggle visibility/i)
    fireEvent.click(toggleBtn)
    expect(passwordInput.type).toBe('text')

    fireEvent.click(toggleBtn)
    expect(passwordInput.type).toBe('password')
  })

  it('displays error message on failed login from HTTP transport', async () => {
    renderWithRuntime({
      transport: async ({ method, url }) => {
        if (method === 'POST' && url === '/auth/admin/login') {
          return {
            status: 401,
            data: { success: false, error: 'Invalid credentials' },
          }
        }
        return { status: 404, data: { error: 'Not found' } }
      },
    })

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: 'wrong@admin.com' },
    })
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'wrongpass' },
    })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeInTheDocument()
    })
  })

  it('redirects to /admin when already authenticated as admin', async () => {
    const storage = createFakeStorage({
      token: 'valid-token',
      userJson: JSON.stringify({
        id: 'admin-1',
        phone: '+2348000000000',
        email: 'admin@majalisp.com',
        role: 'ADMIN',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      lastVerifiedRaw: String(NOW_MS),
    })

    renderWithRuntime({ storage })

    await waitFor(() => {
      expect(screen.getByText('Admin Redirect Target')).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: /admin sign in/i })).not.toBeInTheDocument()
  })
})
