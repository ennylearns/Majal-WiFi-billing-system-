import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import RoutersManagement from './RoutersManagement'
import { adminAPI } from '../services/api'
import toast from 'react-hot-toast'

vi.mock('../services/api', () => ({
  adminAPI: {
    getRouters: vi.fn(),
    createRouter: vi.fn(),
    updateRouter: vi.fn(),
    deleteRouter: vi.fn(),
    testRouterConnection: vi.fn(),
    getProvisionScript: vi.fn(),
  },
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

describe('RoutersManagement Component', () => {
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
      isActive: false,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    })
  })

  it('renders router list with Setup Script buttons and test connection buttons', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: mockRouters,
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
      expect(screen.getByText('Mombasa Branch')).toBeInTheDocument()
    })

    const setupScriptButtons = screen.getAllByRole('button', { name: /setup script/i })
    expect(setupScriptButtons).toHaveLength(2)
  })

  it('opens ProvisioningScriptModal when "Setup Script" action button is clicked', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: mockRouters,
    })
    vi.mocked(adminAPI.getProvisionScript).mockResolvedValueOnce({
      success: true,
      script: '/interface wireguard add name=wg-majal',
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const setupScriptButtons = screen.getAllByRole('button', { name: /setup script/i })
    fireEvent.click(setupScriptButtons[0])

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByText(/Router Provisioning Script/i)).toBeInTheDocument()
    })
  })

  it('Add Router modal only requires Name and Location', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: mockRouters,
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const addRouterButtons = screen.getAllByRole('button', { name: /add router/i })
    fireEvent.click(addRouterButtons[0])

    expect(screen.getByRole('heading', { name: /add router/i })).toBeInTheDocument()

    const nameInput = screen.getByLabelText(/router name/i)
    const locationInput = screen.getByLabelText(/location/i)

    expect(nameInput).toBeRequired()
    expect(locationInput).toBeRequired()

    expect(screen.queryByLabelText(/host \/ ip/i)).not.toBeInTheDocument()
  })

  it('auto-opens ProvisioningScriptModal immediately after submitting Add Router form', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValue({
      success: true,
      data: mockRouters,
    })

    const newRouter = {
      id: 'router-3',
      name: 'Kisumu Hub',
      location: 'Kisumu CBD',
      host: '10.250.0.4',
      port: 8728,
      username: 'router_api_3',
      isActive: true,
      createdAt: '2026-01-02',
      updatedAt: '2026-01-02',
    }

    vi.mocked(adminAPI.createRouter).mockResolvedValueOnce({
      success: true,
      data: newRouter,
    })

    vi.mocked(adminAPI.getProvisionScript).mockResolvedValueOnce({
      success: true,
      script: '/interface wireguard add name=wg-majal listen-port=13231',
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const addRouterBtn = screen.getAllByRole('button', { name: /add router/i })[0]
    fireEvent.click(addRouterBtn)

    const nameInput = screen.getByLabelText(/router name/i)
    const locationInput = screen.getByLabelText(/location/i)

    fireEvent.change(nameInput, { target: { value: 'Kisumu Hub' } })
    fireEvent.change(locationInput, { target: { value: 'Kisumu CBD' } })

    const modal = screen.getByRole('dialog')
    const submitBtn = within(modal).getByRole('button', { name: /^add router$/i })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(adminAPI.createRouter).toHaveBeenCalledWith({
        name: 'Kisumu Hub',
        location: 'Kisumu CBD',
        isActive: true,
      })
    })

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByText(/Kisumu Hub/i)).toBeInTheDocument()
    })
  })

  it('reconciles unified status and shows diagnostic message on Test Connection', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: mockRouters,
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const testButtons = screen.getAllByRole('button', { name: /test/i })

    vi.mocked(adminAPI.testRouterConnection).mockResolvedValueOnce({
      success: true,
      status: 'online',
      message: 'Router connected successfully',
    })
    fireEvent.click(testButtons[0])

    await waitFor(() => {
      expect(screen.getByText('Router connected successfully')).toBeInTheDocument()
    })
    const row1 = screen.getByText('Nairobi Main').closest('tr')!
    expect(within(row1).getAllByText(/^online$/i)).toHaveLength(1)

    vi.mocked(adminAPI.testRouterConnection).mockResolvedValueOnce({
      success: false,
      status: 'tunnel_offline',
      error: 'WireGuard tunnel offline',
    })
    fireEvent.click(testButtons[1])

    await waitFor(() => {
      expect(screen.getByText('WireGuard tunnel offline')).toBeInTheDocument()
    })
    const row2 = screen.getByText('Mombasa Branch').closest('tr')!
    expect(within(row2).getByText('Pending Setup')).toBeInTheDocument()
  })

  it('overrides Online with Auth Error or Unreachable without displaying conflicting badges, and clears on refresh', async () => {
    vi.mocked(adminAPI.getRouters)
      .mockResolvedValueOnce({
        success: true,
        data: [
          { ...mockRouters[0], provisioningStatus: 'online' as const },
          { ...mockRouters[1], isActive: true, provisioningStatus: 'online' as const },
        ],
      })
      .mockResolvedValueOnce({
        success: true,
        data: [
          { ...mockRouters[0], provisioningStatus: 'online' as const },
          { ...mockRouters[1], isActive: true, provisioningStatus: 'online' as const },
        ],
      })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const row1 = screen.getByText('Nairobi Main').closest('tr')!
    const row2 = screen.getByText('Mombasa Branch').closest('tr')!
    expect(within(row1).getByText('Online')).toBeInTheDocument()
    expect(within(row2).getByText('Online')).toBeInTheDocument()

    vi.mocked(adminAPI.testRouterConnection).mockResolvedValueOnce({
      success: false,
      status: 'auth_failed',
      error: 'Invalid credentials',
    })
    fireEvent.click(within(row1).getByRole('button', { name: /test/i }))

    await waitFor(() => {
      expect(within(row1).getByText('Auth Error')).toBeInTheDocument()
    })
    expect(within(row1).getByText('Invalid credentials')).toBeInTheDocument()
    expect(within(row1).queryByText('Online')).not.toBeInTheDocument()

    vi.mocked(adminAPI.testRouterConnection).mockResolvedValueOnce({
      success: false,
      status: 'unreachable',
      error: 'Host unreachable',
    })
    fireEvent.click(within(row2).getByRole('button', { name: /test/i }))

    await waitFor(() => {
      expect(within(row2).getByText('Unreachable')).toBeInTheDocument()
    })
    expect(within(row2).getByText('Host unreachable')).toBeInTheDocument()
    expect(within(row2).queryByText('Online')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

    await waitFor(() => {
      expect(within(row1).getByText('Online')).toBeInTheDocument()
      expect(within(row2).getByText('Online')).toBeInTheDocument()
    })
    expect(screen.queryByText('Invalid credentials')).not.toBeInTheDocument()
    expect(screen.queryByText('Host unreachable')).not.toBeInTheDocument()
  })

  it('renders Pending Setup, Offline, Online, and Inactive status badges based on provisioningStatus', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: [
        { ...mockRouters[0], id: 'r-pending', name: 'Unprovisioned Router', isActive: true, provisioningStatus: 'pending' as const },
        { ...mockRouters[0], id: 'r-online', name: 'Connected Router', isActive: true, provisioningStatus: 'online' as const, tunnelConnected: true },
        { ...mockRouters[0], id: 'r-offline', name: 'Stale Router', isActive: true, provisioningStatus: 'offline' as const, lastHandshakeAt: '2026-01-01T00:00:00Z' },
        { ...mockRouters[1], id: 'r-inactive', name: 'Disabled Router', isActive: false, provisioningStatus: 'inactive' as const },
      ],
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Pending Setup')).toBeInTheDocument()
      expect(screen.getByText('Online')).toBeInTheDocument()
      expect(screen.getByText('Offline')).toBeInTheDocument()
      expect(screen.getByText('Inactive')).toBeInTheDocument()
    })
  })

  it('uses unified collapsed-by-default Advanced network settings layout in Edit Router modal', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValue({
      success: true,
      data: mockRouters,
    })
    vi.mocked(adminAPI.updateRouter).mockResolvedValueOnce({
      success: true,
      data: { ...mockRouters[0], name: 'Nairobi Updated' },
    })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const editButtons = screen.getAllByRole('button', { name: /edit router/i })
    fireEvent.click(editButtons[0])

    expect(screen.getByRole('heading', { name: /edit router/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/router name/i)).toHaveValue('Nairobi Main')
    expect(screen.getByLabelText(/location/i)).toHaveValue('HQ Server Room')
    expect(screen.queryByLabelText(/host \/ ip/i)).not.toBeInTheDocument()

    const toggleBtn = screen.getByRole('button', { name: /advanced network settings/i })
    fireEvent.click(toggleBtn)

    expect(screen.getByLabelText(/host \/ ip/i)).toHaveValue('10.250.0.2')
    expect(screen.getByText(/\(leave blank to keep current\)/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/router name/i), { target: { value: 'Nairobi Updated' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(adminAPI.updateRouter).toHaveBeenCalledWith('router-1', {
        name: 'Nairobi Updated',
        location: 'HQ Server Room',
        host: '10.250.0.2',
        port: 8728,
        username: 'router_api_1',
        isActive: true,
      })
    })
  })

  it('shows distinct toast messages for deactivated vs deleted router outcomes', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(adminAPI.getRouters).mockResolvedValue({
      success: true,
      data: mockRouters,
    })
    vi.mocked(adminAPI.deleteRouter)
      .mockResolvedValueOnce({
        success: true,
        message: 'Router deactivated successfully',
        data: { ...mockRouters[0], isActive: false },
      } as never)
      .mockResolvedValueOnce({
        success: true,
        message: 'Router deleted successfully',
      } as never)

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    const deleteButtons = screen.getAllByRole('button', { name: /delete router/i })
    fireEvent.click(deleteButtons[0])

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Router deactivated (active sessions exist)')
    })

    fireEvent.click(deleteButtons[1])

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Router deleted')
    })

    confirmSpy.mockRestore()
  })

  it('triggers fleet reload when the Refresh button is clicked', async () => {
    vi.mocked(adminAPI.getRouters)
      .mockResolvedValueOnce({ success: true, data: [mockRouters[0]] })
      .mockResolvedValueOnce({ success: true, data: mockRouters })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })
    expect(screen.queryByText('Mombasa Branch')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

    await waitFor(() => {
      expect(screen.getByText('Mombasa Branch')).toBeInTheDocument()
    })
    expect(adminAPI.getRouters).toHaveBeenCalledTimes(2)
  })

  it('wires provisioning retry, copy command/script, and close through useRouterFleet', async () => {
    vi.mocked(adminAPI.getRouters).mockResolvedValueOnce({
      success: true,
      data: mockRouters,
    })
    vi.mocked(adminAPI.getProvisionScript)
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce({
        success: true,
        data: {
          script: '/interface wireguard add name=wg-majal',
          oneLiner: '/tool fetch url="https://api.majal.test/setup.rsc"',
        },
      })

    render(<RoutersManagement />)

    await waitFor(() => {
      expect(screen.getByText('Nairobi Main')).toBeInTheDocument()
    })

    fireEvent.click(screen.getAllByRole('button', { name: /setup script/i })[0])

    await waitFor(() => {
      expect(screen.getByText('Temporary outage')).toBeInTheDocument()
      expect(toast.error).toHaveBeenCalledWith('Failed to load provisioning script')
    })

    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    await waitFor(() => {
      expect(
        screen.getByText('/tool fetch url="https://api.majal.test/setup.rsc"')
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /copy command/i }))
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        '/tool fetch url="https://api.majal.test/setup.rsc"'
      )
      expect(toast.success).toHaveBeenCalledWith('Quick setup command copied to clipboard')
    })

    fireEvent.click(screen.getByRole('button', { name: /copy script/i }))
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        '/interface wireguard add name=wg-majal'
      )
      expect(toast.success).toHaveBeenCalledWith('Provisioning script copied to clipboard')
    })

    fireEvent.click(screen.getAllByRole('button', { name: /close/i })[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
