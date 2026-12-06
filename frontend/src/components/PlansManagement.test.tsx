import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import toast from 'react-hot-toast'
import PlansManagement, { PlanModal } from './PlansManagement'
import { adminEndpoints, HttpError } from '../modules/http'

vi.mock('../modules/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../modules/http')>()
  return {
    ...actual,
    adminEndpoints: {
      getPlans: vi.fn(),
      createPlan: vi.fn(),
      updatePlan: vi.fn(),
      deletePlan: vi.fn(),
      getRouters: vi.fn(),
    },
  }
})

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('PlansManagement Component and PlanModal', () => {
  const mockRouters = [
    {
      id: 'router-1',
      name: 'Nairobi Main',
      location: 'HQ Server Room',
      host: '10.250.0.2',
      port: 8728,
      username: 'router_api_1',
      isActive: true,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'router-2',
      name: 'Mombasa Branch',
      location: 'Branch 2',
      host: '10.250.0.3',
      port: 8728,
      username: 'router_api_2',
      isActive: true,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const mockPlans = [
    {
      id: 'plan-1',
      name: 'Daily Pass',
      description: 'Standard daily access',
      price: 100,
      duration: 24,
      dataLimit: '10GB',
      speedLimit: '10Mbps',
      isActive: true,
      routerId: 'router-1',
      router: {
        id: 'router-1',
        name: 'Nairobi Main',
        location: 'HQ Server Room',
      },
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminEndpoints.getPlans).mockResolvedValue(mockPlans)
    vi.mocked(adminEndpoints.getRouters).mockResolvedValue(mockRouters)
  })

  it('fetches routers on mount and disables drawer submit button while loading', async () => {
    let resolveRouters: (value: any) => void
    const routersPromise = new Promise((resolve) => {
      resolveRouters = resolve
    })
    vi.mocked(adminEndpoints.getRouters).mockReturnValueOnce(routersPromise as any)

    render(<PlansManagement />)

    await waitFor(() => {
      expect(screen.getByText('Daily Pass')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))

    expect(adminEndpoints.getRouters).toHaveBeenCalledTimes(1)

    const submitBtn = screen.getByRole('button', { name: /create plan/i })
    expect(submitBtn).toBeDisabled()

    resolveRouters!(mockRouters)

    await waitFor(() => {
      expect(submitBtn).not.toBeDisabled()
    })
  })

  it('renders required Router select field with options labelled "{name} — {location}" and no Advanced Settings', async () => {
    render(<PlansManagement />)

    await waitFor(() => {
      expect(screen.getByText('Daily Pass')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))

    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    expect(select).toBeRequired()

    expect(screen.getByText('Nairobi Main — HQ Server Room')).toBeInTheDocument()
    expect(screen.getByText('Mombasa Branch — Branch 2')).toBeInTheDocument()
    expect(screen.queryByText(/advanced settings/i)).not.toBeInTheDocument()
  })

  it('sends routerId in create payload', async () => {
    vi.mocked(adminEndpoints.createPlan).mockResolvedValueOnce({
      ...mockPlans[0],
      id: 'plan-new',
    })

    render(<PlansManagement />)

    await waitFor(() => {
      expect(screen.getByText('Daily Pass')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /new plan/i }))

    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement

    fireEvent.change(screen.getByPlaceholderText(/e\.g\., 24-Hour Unlimited/i), {
      target: { value: 'New Test Plan' },
    })
    fireEvent.change(screen.getByPlaceholderText('500'), {
      target: { value: '250' },
    })
    fireEvent.change(screen.getByPlaceholderText('24'), {
      target: { value: '48' },
    })
    fireEvent.change(screen.getByPlaceholderText('10GB'), {
      target: { value: '50GB' },
    })
    fireEvent.change(screen.getByPlaceholderText('20Mbps'), {
      target: { value: '50Mbps' },
    })

    fireEvent.change(select, { target: { value: 'router-2' } })
    expect(select.value).toBe('router-2')

    fireEvent.click(screen.getByRole('button', { name: /create plan/i }))

    await waitFor(() => {
      expect(adminEndpoints.createPlan).toHaveBeenCalledWith({
        name: 'New Test Plan',
        description: '',
        price: 250,
        duration: 48,
        dataLimit: '50GB',
        speedLimit: '50Mbps',
        routerId: 'router-2',
      })
    })
  })

  it('pre-selects plan current router when opened in edit drawer and sends updated routerId on update', async () => {
    vi.mocked(adminEndpoints.updatePlan).mockResolvedValueOnce(mockPlans[0])

    render(<PlansManagement />)

    await waitFor(() => {
      expect(screen.getByText('Daily Pass')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /edit daily pass/i }))

    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    expect(select.value).toBe('router-1')

    fireEvent.change(select, { target: { value: 'router-2' } })
    fireEvent.click(screen.getByRole('button', { name: /update plan/i }))

    await waitFor(() => {
      expect(adminEndpoints.updatePlan).toHaveBeenCalledWith('plan-1', {
        name: 'Daily Pass',
        description: 'Standard daily access',
        price: 100,
        duration: 24,
        dataLimit: '10GB',
        speedLimit: '10Mbps',
        routerId: 'router-2',
      })
    })
  })

  it('PlanModal can be rendered standalone and pre-selects current router', async () => {
    const handleClose = vi.fn()
    const handleSuccess = vi.fn()

    render(
      <PlanModal
        isOpen={true}
        plan={mockPlans[0]}
        onClose={handleClose}
        onSuccess={handleSuccess}
      />
    )

    await waitFor(() => {
      expect(screen.getByLabelText(/^router$/i)).toBeInTheDocument()
    })

    const select = screen.getByLabelText(/^router$/i) as HTMLSelectElement
    expect(select.value).toBe('router-1')
  })

  it('surfaces HttpError.message in error toasts when loading plans or routers fails', async () => {
    vi.mocked(adminEndpoints.getPlans).mockRejectedValueOnce(
      new HttpError({ status: 500, message: 'Plans catalog unreachable' })
    )
    vi.mocked(adminEndpoints.getRouters).mockRejectedValueOnce(
      new HttpError({ status: 503, message: 'Router inventory offline' })
    )

    render(<PlansManagement />)

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Plans catalog unreachable')
      expect(toast.error).toHaveBeenCalledWith('Router inventory offline')
    })
  })

  it('surfaces HttpError.message in error toasts when saving or deleting a plan fails', async () => {
    vi.mocked(adminEndpoints.updatePlan).mockRejectedValueOnce(
      new HttpError({ status: 400, message: 'Price must be positive' })
    )

    render(<PlansManagement />)

    await waitFor(() => {
      expect(screen.getByText('Daily Pass')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /edit daily pass/i }))
    fireEvent.click(await screen.findByRole('button', { name: /update plan/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Price must be positive')
    })

    fireEvent.click(screen.getByRole('button', { name: /close drawer/i }))

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(adminEndpoints.deletePlan).mockRejectedValueOnce(
      new HttpError({ status: 409, message: 'Plan has active sessions' })
    )

    fireEvent.click(screen.getByRole('button', { name: /delete daily pass/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Plan has active sessions')
    })
    confirmSpy.mockRestore()
  })

  it('PlanModal surfaces HttpError.message when router loading fails', async () => {
    vi.mocked(adminEndpoints.getRouters).mockRejectedValueOnce(
      new HttpError({ status: 503, message: 'Routers API unavailable' })
    )

    render(
      <PlanModal
        isOpen={true}
        plan={mockPlans[0]}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Routers API unavailable')
    })
  })

  it('PlanModal surfaces HttpError.message when saving fails', async () => {
    vi.mocked(adminEndpoints.updatePlan).mockRejectedValueOnce(
      new HttpError({ status: 400, message: 'Router ID cannot be empty' })
    )

    render(
      <PlanModal
        isOpen={true}
        plan={mockPlans[0]}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    const select = (await screen.findByLabelText(/^router$/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(select.value).toBe('router-1')
    })

    fireEvent.click(screen.getByRole('button', { name: /update plan/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Router ID cannot be empty')
    })
  })
})
