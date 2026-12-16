import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import PlansManagement from './PlansManagement'
import type { HttpTransport, HttpTransportRequest } from '../modules/http'
import { createRuntime, RuntimeProvider } from '../runtime'

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const mockRouters = [
  { id: 'router-1', name: 'Nairobi Main', location: 'HQ Server Room', host: '10.250.0.2', port: 8728, username: 'router_api_1', isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  { id: 'router-2', name: 'Mombasa Branch', location: 'Branch 2', host: '10.250.0.3', port: 8728, username: 'router_api_2', isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
]

const mockPlans = [
  { id: 'plan-1', name: 'Daily Pass', description: 'Standard daily access', price: 100, duration: 24, dataLimit: '10GB', speedLimit: '10Mbps', isActive: true, routerId: 'router-1', router: { id: 'router-1', name: 'Nairobi Main', location: 'HQ Server Room' }, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
]

function renderWithRuntime(transport?: HttpTransport) {
  const defaultTransport: HttpTransport = async ({ url }) =>
    url === '/admin/plans'
      ? { status: 200, data: { success: true, data: mockPlans } }
      : { status: 200, data: { success: true, data: mockRouters } }
  const runtime = createRuntime({
    transport: transport ?? defaultTransport,
    storage: { read: () => ({ token: 'test-token', userJson: null, lastVerifiedRaw: null }), write: () => {}, clear: () => {} },
    clock: { now: () => 1_700_000_000_000 },
  })
  return render(
    <RuntimeProvider runtime={runtime}>
      <PlansManagement />
    </RuntimeProvider>
  )
}

describe('PlansManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fetches routers on mount and disables drawer submit button while loading', async () => {
    let resolveRouters!: (value: { status: number; data: unknown }) => void
    renderWithRuntime(({ url }) =>
      url === '/admin/plans'
        ? Promise.resolve({ status: 200, data: { success: true, data: mockPlans } })
        : new Promise((resolve) => { resolveRouters = resolve })
    )

    await waitFor(() => expect(screen.getByText('Daily Pass')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))
    const submitBtn = screen.getByRole('button', { name: /create plan/i })
    expect(submitBtn).toBeDisabled()

    resolveRouters({ status: 200, data: { success: true, data: mockRouters } })
    await waitFor(() => expect(submitBtn).not.toBeDisabled())
  })

  it('renders required Router select field with options labelled "{name} — {location}"', async () => {
    renderWithRuntime()
    await waitFor(() => expect(screen.getByText('Daily Pass')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))

    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    expect(select).toBeRequired()
    expect(screen.getByText('Nairobi Main — HQ Server Room')).toBeInTheDocument()
    expect(screen.getByText('Mombasa Branch — Branch 2')).toBeInTheDocument()
  })

  it('sends routerId in create payload', async () => {
    const requests: HttpTransportRequest[] = []
    renderWithRuntime(async (req) => {
      requests.push(req)
      if (req.method === 'POST' && req.url === '/admin/plans') {
        return { status: 201, data: { success: true, data: { ...mockPlans[0], id: 'plan-new' } } }
      }
      return req.url === '/admin/plans'
        ? { status: 200, data: { success: true, data: mockPlans } }
        : { status: 200, data: { success: true, data: mockRouters } }
    })

    await waitFor(() => expect(screen.getByText('Daily Pass')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))
    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    fireEvent.change(screen.getByPlaceholderText(/e\.g\., 24-Hour Unlimited/i), { target: { value: 'New Test Plan' } })
    fireEvent.change(screen.getByPlaceholderText('500'), { target: { value: '250' } })
    fireEvent.change(screen.getByPlaceholderText('24'), { target: { value: '48' } })
    fireEvent.change(screen.getByPlaceholderText('10GB'), { target: { value: '50GB' } })
    fireEvent.change(screen.getByPlaceholderText('20Mbps'), { target: { value: '50Mbps' } })
    fireEvent.change(select, { target: { value: 'router-2' } })
    fireEvent.click(screen.getByRole('button', { name: /create plan/i }))

    await waitFor(() => {
      expect(requests).toContainEqual(expect.objectContaining({
        method: 'POST',
        url: '/admin/plans',
        data: { name: 'New Test Plan', description: '', price: 250, duration: 48, dataLimit: '50GB', speedLimit: '50Mbps', routerId: 'router-2' },
      }))
    })
  })

  it('pre-selects plan current router when opened in edit drawer and sends updated routerId on update', async () => {
    const requests: HttpTransportRequest[] = []
    renderWithRuntime(async (req) => {
      requests.push(req)
      if (req.method === 'PUT' && req.url === '/admin/plans/plan-1') {
        return { status: 200, data: { success: true, data: mockPlans[0] } }
      }
      return req.url === '/admin/plans'
        ? { status: 200, data: { success: true, data: mockPlans } }
        : { status: 200, data: { success: true, data: mockRouters } }
    })

    await waitFor(() => expect(screen.getByText('Daily Pass')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /edit daily pass/i }))
    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    expect(select.value).toBe('router-1')
    fireEvent.change(select, { target: { value: 'router-2' } })
    fireEvent.click(screen.getByRole('button', { name: /update plan/i }))

    await waitFor(() => {
      expect(requests).toContainEqual(expect.objectContaining({
        method: 'PUT',
        url: '/admin/plans/plan-1',
        data: { name: 'Daily Pass', description: 'Standard daily access', price: 100, duration: 24, dataLimit: '10GB', speedLimit: '10Mbps', routerId: 'router-2' },
      }))
    })
  })

  it('surfaces HttpError.message in error toasts when loading plans or routers fails', async () => {
    renderWithRuntime(async ({ url }) =>
      url === '/admin/plans'
        ? { status: 500, data: { success: false, error: 'Plans catalog unreachable' } }
        : { status: 503, data: { success: false, error: 'Router inventory offline' } }
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Plans catalog unreachable')
      expect(toast.error).toHaveBeenCalledWith('Router inventory offline')
    })
  })

  it('surfaces HttpError.message in error toasts when saving or deleting a plan fails', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderWithRuntime(async ({ method, url }) => {
      if (method === 'PUT') return { status: 400, data: { success: false, error: 'Price must be positive' } }
      if (method === 'DELETE') return { status: 409, data: { success: false, error: 'Plan has active sessions' } }
      return url === '/admin/plans'
        ? { status: 200, data: { success: true, data: mockPlans } }
        : { status: 200, data: { success: true, data: mockRouters } }
    })

    await waitFor(() => expect(screen.getByText('Daily Pass')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /edit daily pass/i }))
    fireEvent.click(await screen.findByRole('button', { name: /update plan/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Price must be positive'))

    fireEvent.click(screen.getByRole('button', { name: /close drawer/i }))
    fireEvent.click(screen.getByRole('button', { name: /delete daily pass/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Plan has active sessions'))
    confirmSpy.mockRestore()
  })
})
