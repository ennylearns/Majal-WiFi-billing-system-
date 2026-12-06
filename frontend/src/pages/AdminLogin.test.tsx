import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import AdminLogin from './AdminLogin'

const mockLogin = vi.fn()
let mockIsAdmin = false

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    login: mockLogin,
    isAdmin: mockIsAdmin,
  }),
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('AdminLogin Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsAdmin = false
  })

  it('renders split dark-theme admin login layout, brand mark, inputs, and submit button', () => {
    const { container } = render(
      <MemoryRouter>
        <AdminLogin />
      </MemoryRouter>
    )

    const layout = container.firstChild as HTMLElement
    expect(layout.className).toContain('bg-admin-canvas')
    expect(layout.className).toContain('min-h-screen')
    expect(layout.className).toContain('grid')

    expect(screen.getByText('MAJAL')).toHaveClass('font-display', 'font-semibold', 'text-sm', 'text-admin-text')
    expect(screen.getByText('ISP')).toHaveClass('font-display', 'font-semibold', 'text-sm', 'text-admin-text')
    expect(screen.getByRole('heading', { name: /admin sign in/i })).toBeInTheDocument()
    expect(screen.getByText(/enter your operator credentials to continue/i)).toBeInTheDocument()

    const emailInput = screen.getByLabelText(/email/i)
    expect(emailInput.className).toContain('bg-admin-control')
    expect(emailInput.className).toContain('border-admin-border')
    expect(emailInput.className).toContain('rounded-control')

    const submitBtn = screen.getByRole('button', { name: /sign in/i })
    expect(submitBtn.className).toContain('bg-admin-accent')
    expect(submitBtn.className).toContain('text-admin-accent-on')
    expect(submitBtn.className).toContain('rounded-control')

    expect(screen.getByRole('link', { name: /back to customer portal/i })).toHaveAttribute('href', '/')
    expect(screen.queryByText(/admin123/i)).not.toBeInTheDocument()
  })

  it('toggles password visibility', () => {
    render(
      <MemoryRouter>
        <AdminLogin />
      </MemoryRouter>
    )

    const passwordInput = screen.getByLabelText(/password/i) as HTMLInputElement
    expect(passwordInput.type).toBe('password')

    const toggleBtn = screen.getByLabelText(/toggle visibility/i)
    fireEvent.click(toggleBtn)
    expect(passwordInput.type).toBe('text')

    fireEvent.click(toggleBtn)
    expect(passwordInput.type).toBe('password')
  })

  it('displays error message and error border styling on failed login', async () => {
    mockLogin.mockResolvedValueOnce({ success: false, error: 'Invalid credentials' })

    render(
      <MemoryRouter>
        <AdminLogin />
      </MemoryRouter>
    )

    const emailInput = screen.getByLabelText(/email/i)
    const passwordInput = screen.getByLabelText(/password/i)
    const submitBtn = screen.getByRole('button', { name: /sign in/i })

    fireEvent.change(emailInput, { target: { value: 'wrong@admin.com' } })
    fireEvent.change(passwordInput, { target: { value: 'wrongpass' } })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      const errorMsg = screen.getByText('Invalid credentials')
      expect(errorMsg).toBeInTheDocument()
      expect(emailInput.className).toContain('border-admin-danger')
      expect(passwordInput.className).toContain('border-admin-danger')
    })
  })

  it('redirects to /admin only when isAdmin is true', () => {
    mockIsAdmin = true

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <Routes>
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={<div>Admin Redirect Target</div>} />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByText('Admin Redirect Target')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /admin sign in/i })).not.toBeInTheDocument()
  })
})
