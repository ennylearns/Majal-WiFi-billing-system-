import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import toast from 'react-hot-toast'
import RoutersManagement from './RoutersManagement'
import { useRouterFleet } from '../hooks/useRouterFleet'
import type { Router } from '../types'
import type { RouterFleetRow } from '../modules/router-fleet'

vi.mock('../hooks/useRouterFleet', () => ({
  useRouterFleet: vi.fn(),
}))

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const sampleRouters: Router[] = [
  {
    id: 'router-1',
    name: 'Nairobi Main',
    location: 'HQ Server Room',
    host: '10.250.0.2',
    port: 8728,
    username: 'router_api_1',
    isActive: true,
    provisioningStatus: 'online',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'router-2',
    name: 'Mombasa Branch',
    location: 'Coast Hub',
    host: '10.250.0.3',
    port: 8728,
    username: 'router_api_2',
    isActive: false,
    provisioningStatus: 'inactive',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
]

function makeRow(
  router: Router,
  unifiedStatus: RouterFleetRow['unifiedStatus'],
  diagnostic: RouterFleetRow['diagnostic'] = { status: 'idle' }
): RouterFleetRow {
  return { router, unifiedStatus, diagnostic }
}

function createMockFleetHook(overrides: Partial<ReturnType<typeof useRouterFleet>> = {}) {
  return {
    routers: sampleRouters,
    rows: [
      makeRow(sampleRouters[0], 'online'),
      makeRow(sampleRouters[1], 'inactive'),
    ],
    diagnostics: {},
    highlightedRouterId: null,
    loading: false,
    refreshing: false,
    modalOpen: false,
    modalMode: 'create' as const,
    editingRouterId: null,
    formValues: {
      name: '',
      location: '',
      host: '',
      port: '8728',
      username: 'admin',
      password: '',
    },
    showAdvancedSettings: false,
    submitting: false,
    wizard: {
      open: false,
      step: 'identify' as const,
      router: null,
      script: '',
      oneLiner: '',
      loading: false,
      error: null,
      submitError: null,
      copiedTarget: null,
      checkIn: {
        status: 'waiting' as const,
        diagnosticStatus: null,
        message: null,
      },
      configure: {
        interfaces: [],
        interfacesLoading: false,
        interfacesError: null,
        selectedPorts: [],
        antiShare: false,
        submitting: false,
        submitError: null,
      },
      readiness: {
        status: 'idle' as const,
        result: null,
        error: null,
      },
    },
    portalQrRouter: null,
    portalCopiedSource: null,
    loadRouters: vi.fn().mockResolvedValue({ ok: true, routers: sampleRouters }),
    refreshRouters: vi.fn().mockResolvedValue({ ok: true, routers: sampleRouters }),
    openCreateModal: vi.fn(),
    openEditModal: vi.fn(),
    closeModal: vi.fn(),
    setFormField: vi.fn(),
    toggleAdvancedSettings: vi.fn(),
    submitForm: vi.fn().mockResolvedValue({ ok: true, mode: 'create', router: sampleRouters[0] }),
    deleteRouter: vi.fn().mockResolvedValue({ ok: true, outcome: 'deleted', routerId: 'router-1' }),
    checkRouterReadiness: vi.fn().mockResolvedValue({ status: 'online', message: 'Router online' }),
    testRouterConnection: vi.fn().mockResolvedValue({ status: 'online', message: 'Router online' }),
    openProvisioning: vi.fn().mockResolvedValue({ ok: true, script: '/ip', oneLiner: '/tool' }),
    resumeSetup: vi.fn().mockResolvedValue({ ok: true, script: '/ip', oneLiner: '/tool' }),
    reconfigureRouter: vi.fn().mockResolvedValue({ ok: true, interfaces: [] }),
    closeProvisioning: vi.fn(),
    retryProvisioning: vi.fn().mockResolvedValue({ ok: true, script: '/ip', oneLiner: '/tool' }),
    copyProvisioning: vi.fn().mockResolvedValue({ ok: true, target: 'command' }),
    continueWizard: vi.fn().mockReturnValue(true),
    loadWizardInterfaces: vi.fn().mockResolvedValue({ ok: true, interfaces: [] }),
    toggleHotspotPort: vi.fn(),
    setWizardAntiShare: vi.fn(),
    submitHotspotConfiguration: vi.fn().mockResolvedValue({ ok: true, router: sampleRouters[0] }),
    runWizardReadiness: vi.fn().mockResolvedValue({ status: 'online', message: 'All 5 checks passed', ready: true }),
    addAnotherRouter: vi.fn(),
    goToRouter: vi.fn().mockResolvedValue({ ok: true, routers: sampleRouters }),
    getPortalUrl: vi.fn((routerId: string) => `https://wifi.majal.test/?routerId=${routerId}`),
    openPortalQr: vi.fn(),
    closePortalQr: vi.fn(),
    copyPortalUrl: vi.fn().mockResolvedValue({
      ok: true,
      url: 'https://wifi.majal.test/?routerId=router-1',
      source: 'fleet',
    }),
    ...overrides,
  }
}

describe('RoutersManagement Component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders table rows, unified status badges, diagnostic messages, and wires Test and Refresh buttons', async () => {
    const fleet = createMockFleetHook({
      rows: [
        makeRow({ ...sampleRouters[0], id: 'r-pending', name: 'Pending Router' }, 'pending'),
        makeRow({ ...sampleRouters[0], id: 'r-online', name: 'Online Router' }, 'online', {
          status: 'online',
          message: 'Router connected successfully',
        }),
        makeRow(
          {
            ...sampleRouters[0],
            id: 'r-offline',
            name: 'Offline Router',
            lastHandshakeAt: '2026-01-01T00:00:00Z',
          },
          'offline'
        ),
        makeRow({ ...sampleRouters[1], id: 'r-inactive', name: 'Inactive Router' }, 'inactive'),
        makeRow({ ...sampleRouters[0], id: 'r-auth', name: 'Auth Router' }, 'auth_failed', {
          status: 'auth_failed',
          message: 'Invalid credentials',
        }),
        makeRow({ ...sampleRouters[0], id: 'r-unreach', name: 'Unreachable Router' }, 'unreachable', {
          status: 'unreachable',
          message: 'Host unreachable',
        }),
      ],
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    const table = screen.getByRole('table')
    expect(within(table).getByText('Pending Setup')).toBeInTheDocument()
    expect(within(table).getByText('Online')).toBeInTheDocument()
    expect(within(table).getByText('Offline')).toBeInTheDocument()
    expect(within(table).getByText('Inactive')).toBeInTheDocument()
    expect(within(table).getByText('Auth Error')).toBeInTheDocument()
    expect(within(table).getByText('Unreachable')).toBeInTheDocument()
    expect(within(table).getByText('Router connected successfully')).toBeInTheDocument()
    expect(within(table).getByText('Invalid credentials')).toBeInTheDocument()
    expect(within(table).getByText('Host unreachable')).toBeInTheDocument()

    const authRow = screen.getByText('Auth Router').closest('tr')!
    expect(within(authRow).queryByText('Online')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /test connection for online router/i }))
    expect(fleet.checkRouterReadiness).toHaveBeenCalledWith('r-online')

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(fleet.refreshRouters).toHaveBeenCalledTimes(1)
  })

  it('opens 4-step wizard for Add Router and keeps Edit Router modal intact', async () => {
    const fleetWizardStep1 = createMockFleetHook({
      modalOpen: false,
      showAdvancedSettings: false,
      formValues: {
        name: 'Kisumu Hub',
        location: 'Kisumu CBD',
        host: '',
        port: '8728',
        username: 'admin',
        password: '',
      },
      wizard: {
        open: true,
        step: 'identify',
        router: null,
        script: '',
        oneLiner: '',
        loading: false,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: { status: 'waiting', diagnosticStatus: null, message: null },
        configure: {
          interfaces: [],
          interfacesLoading: false,
          interfacesError: null,
          selectedPorts: [],
          antiShare: false,
          submitting: false,
          submitError: null,
        },
        readiness: {
          status: 'idle' as const,
          result: null,
          error: null,
        },
      },
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleetWizardStep1)

    const { rerender } = render(<RoutersManagement />)

    expect(screen.getByRole('heading', { name: /provision router/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/router name/i)).toBeRequired()
    expect(screen.getByLabelText(/location/i)).toBeRequired()
    expect(screen.queryByLabelText(/host \/ ip/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /advanced network settings/i }))
    expect(fleetWizardStep1.toggleAdvancedSettings).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText(/router name/i), { target: { value: 'Kisumu New' } })
    expect(fleetWizardStep1.setFormField).toHaveBeenCalledWith('name', 'Kisumu New')

    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /create & continue/i }))
    await waitFor(() => {
      expect(fleetWizardStep1.submitForm).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith('Router created')
    })

    const fleetEdit = createMockFleetHook({
      modalOpen: true,
      modalMode: 'edit',
      showAdvancedSettings: true,
      formValues: {
        name: 'Nairobi Main',
        location: 'HQ Server Room',
        host: '10.250.0.2',
        port: '8728',
        username: 'router_api_1',
        password: '',
      },
      submitForm: vi.fn().mockResolvedValue({ ok: true, mode: 'edit', router: sampleRouters[0] }),
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleetEdit)
    rerender(<RoutersManagement />)

    expect(screen.getByRole('heading', { name: /edit router/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/host \/ ip/i)).toHaveValue('10.250.0.2')
    expect(screen.getByText(/\(leave blank to keep current\)/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => {
      expect(fleetEdit.submitForm).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith('Router updated')
    })
  })

  it('guards delete with confirmation and shows distinct toast messages for deactivated, deleted, and error outcomes', async () => {
    const confirmSpy = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)

    const deleteRouter = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, outcome: 'deactivated', routerId: 'router-1' })
      .mockResolvedValueOnce({ ok: true, outcome: 'deleted', routerId: 'router-2' })
      .mockResolvedValueOnce({ ok: false, error: 'Router has locked billing records' })

    const fleet = createMockFleetHook({ deleteRouter })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    const deleteButtons = screen.getAllByRole('button', { name: /delete router/i })

    fireEvent.click(deleteButtons[0])
    expect(deleteRouter).not.toHaveBeenCalled()

    fireEvent.click(deleteButtons[0])
    await waitFor(() => {
      expect(deleteRouter).toHaveBeenCalledWith('router-1')
      expect(toast.success).toHaveBeenCalledWith('Router deactivated (active sessions exist)')
    })

    fireEvent.click(deleteButtons[1])
    await waitFor(() => {
      expect(deleteRouter).toHaveBeenCalledWith('router-2')
      expect(toast.success).toHaveBeenCalledWith('Router deleted')
    })

    fireEvent.click(deleteButtons[0])
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Router has locked billing records')
    })

    confirmSpy.mockRestore()
  })

  it('wires Provisioning wizard open, retry, copy, continue, and close through useRouterFleet', async () => {
    const openProvisioning = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Temporary outage' })
    const copyProvisioning = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, target: 'command' })
      .mockResolvedValueOnce({ ok: true, target: 'script' })
      .mockResolvedValueOnce({ ok: false, target: 'script', error: 'Clipboard unavailable' })
    const continueWizard = vi.fn().mockReturnValue(true)

    const fleet = createMockFleetHook({
      openProvisioning,
      copyProvisioning,
      continueWizard,
      wizard: {
        open: true,
        step: 'provision',
        router: { id: 'router-1', name: 'Nairobi Main', location: 'HQ Server Room' },
        script: '/interface wireguard add name=wg-majal',
        oneLiner: '/tool fetch url="https://api.majal.test/setup.rsc"',
        loading: false,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
        configure: {
          interfaces: [],
          interfacesLoading: false,
          interfacesError: null,
          selectedPorts: [],
          antiShare: false,
          submitting: false,
          submitError: null,
        },
        readiness: {
          status: 'idle' as const,
          result: null,
          error: null,
        },
      },
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    fireEvent.click(screen.getAllByRole('button', { name: /setup script/i })[0])
    await waitFor(() => {
      expect(openProvisioning).toHaveBeenCalledWith(sampleRouters[0])
      expect(toast.error).toHaveBeenCalledWith('Failed to load provisioning script')
    })

    fireEvent.click(screen.getByRole('button', { name: /copy command/i }))
    await waitFor(() => {
      expect(copyProvisioning).toHaveBeenCalledWith('command')
      expect(toast.success).toHaveBeenCalledWith('Quick setup command copied to clipboard')
    })

    fireEvent.click(screen.getByRole('button', { name: /copy script/i }))
    await waitFor(() => {
      expect(copyProvisioning).toHaveBeenCalledWith('script')
      expect(toast.success).toHaveBeenCalledWith('Provisioning script copied to clipboard')
    })

    fireEvent.click(screen.getByRole('button', { name: /copy script/i }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to copy to clipboard')
    })

    fireEvent.click(screen.getByRole('button', { name: /^continue$/i }))
    expect(continueWizard).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getAllByRole('button', { name: /close/i })[0])
    expect(fleet.closeProvisioning).toHaveBeenCalledTimes(1)
  })

  it('wires Step 3 interface selection, Anti-Share switch, and Finish setup through useRouterFleet', async () => {
    const toggleHotspotPort = vi.fn()
    const setWizardAntiShare = vi.fn()
    const submitHotspotConfiguration = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, router: sampleRouters[0] })

    const fleet = createMockFleetHook({
      toggleHotspotPort,
      setWizardAntiShare,
      submitHotspotConfiguration,
      wizard: {
        open: true,
        step: 'configure',
        router: { id: 'router-1', name: 'Nairobi Main', location: 'HQ Server Room' },
        script: '',
        oneLiner: '',
        loading: false,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
        configure: {
          interfaces: [
            { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
            { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
          ],
          interfacesLoading: false,
          interfacesError: null,
          selectedPorts: ['ether2'],
          antiShare: false,
          submitting: false,
          submitError: null,
        },
        readiness: {
          status: 'idle' as const,
          result: null,
          error: null,
        },
      },
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    fireEvent.click(screen.getByRole('checkbox', { name: /ether2/i }))
    expect(toggleHotspotPort).toHaveBeenCalledWith('ether2')

    fireEvent.click(screen.getByRole('switch', { name: /anti-share/i }))
    expect(setWizardAntiShare).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: /finish setup/i }))
    await waitFor(() => {
      expect(submitHotspotConfiguration).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledWith('Hotspot configured on router')
    })
  })

  it('displays structured 5-check Router Readiness feedback and highlighted row in the fleet table', () => {
    const fleet = createMockFleetHook({
      highlightedRouterId: 'router-1',
      rows: [
        makeRow(sampleRouters[0], 'unconfigured', {
          status: 'unconfigured',
          ready: false,
          boardModel: 'RB750Gr3',
          routerOsVersion: '7.16.2 (stable)',
          message: 'login.html missing',
          checks: {
            tunnel: { passed: true, detail: 'WireGuard tunnel active' },
            api: {
              passed: true,
              detail: 'Connected to RB750Gr3 (RouterOS 7.16.2 (stable))',
              boardModel: 'RB750Gr3',
              routerOsVersion: '7.16.2 (stable)',
            },
            hotspot: { passed: true, detail: 'majal-hotspot active' },
            redirect: { passed: true, detail: 'Walled garden allows portal' },
            loginPage: { passed: false, detail: 'login.html missing' },
          },
        }),
        makeRow(sampleRouters[1], 'inactive'),
      ],
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    const table = screen.getByRole('table')
    expect(within(table).getByText('Unconfigured')).toBeInTheDocument()
    expect(within(table).getByText('WireGuard Tunnel')).toBeInTheDocument()
    expect(within(table).getByText('RouterOS API')).toBeInTheDocument()
    expect(within(table).getByText('Hotspot')).toBeInTheDocument()
    expect(within(table).getByText('Captive Portal Redirect')).toBeInTheDocument()
    expect(within(table).getByText('Login Page')).toBeInTheDocument()
    expect(within(table).getAllByText('Pass')).toHaveLength(4)
    expect(within(table).getAllByText('Fail')).toHaveLength(1)

    const highlightedRow = screen.getByText('Nairobi Main').closest('tr')!
    expect(highlightedRow).toHaveAttribute('data-highlighted', 'true')
  })

  it('wires fleet table Portal QR action, Portal QR modal, and Step 4 portal copy through useRouterFleet', async () => {
    const openPortalQr = vi.fn()
    const closePortalQr = vi.fn()
    const copyPortalUrl = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        url: 'https://wifi.majal.test/?routerId=router-1',
        source: 'fleet',
      })
      .mockResolvedValueOnce({
        ok: false,
        url: 'https://wifi.majal.test/?routerId=router-1',
        source: 'fleet',
        error: 'Clipboard unavailable',
      })

    const initialFleet = createMockFleetHook({
      openPortalQr,
      closePortalQr,
      copyPortalUrl,
    })
    vi.mocked(useRouterFleet).mockReturnValue(initialFleet)

    const { rerender } = render(<RoutersManagement />)

    fireEvent.click(screen.getByRole('button', { name: /portal qr for nairobi main/i }))
    expect(openPortalQr).toHaveBeenCalledWith(sampleRouters[0])

    const portalModalFleet = createMockFleetHook({
      openPortalQr,
      closePortalQr,
      copyPortalUrl,
      portalQrRouter: {
        id: 'router-1',
        name: 'Nairobi Main',
        location: 'HQ Server Room',
      },
      portalCopiedSource: 'fleet',
    })
    vi.mocked(useRouterFleet).mockReturnValue(portalModalFleet)
    rerender(<RoutersManagement />)

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /captive portal qr/i })).toBeInTheDocument()
    expect(within(dialog).getByText('Nairobi Main (HQ Server Room)')).toBeInTheDocument()
    expect(
      within(dialog).getByText('https://wifi.majal.test/?routerId=router-1')
    ).toBeInTheDocument()
    expect(dialog.querySelector('canvas')).toBeInTheDocument()

    const openLink = within(dialog).getByRole('link', { name: /open portal/i })
    expect(openLink).toHaveAttribute('href', 'https://wifi.majal.test/?routerId=router-1')
    expect(openLink).toHaveAttribute('target', '_blank')
    expect(openLink).toHaveAttribute('rel', 'noopener noreferrer')

    expect(within(dialog).getByRole('button', { name: /download png/i })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /print/i })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: /copied!/i }))
    await waitFor(() => {
      expect(copyPortalUrl).toHaveBeenCalledWith(
        'https://wifi.majal.test/?routerId=router-1',
        'fleet'
      )
      expect(toast.success).toHaveBeenCalledWith('Captive Portal link copied to clipboard')
    })

    fireEvent.click(within(dialog).getByRole('button', { name: /copied!/i }))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to copy to clipboard')
    })

    fireEvent.click(within(dialog).getAllByRole('button', { name: /close/i })[0])
    expect(closePortalQr).toHaveBeenCalledTimes(1)

    const step4Fleet = createMockFleetHook({
      copyPortalUrl: vi.fn().mockResolvedValue({
        ok: true,
        url: 'https://wifi.majal.test/?routerId=router-2',
        source: 'wizard',
      }),
      wizard: {
        open: true,
        step: 'done',
        router: { id: 'router-2', name: 'Mombasa Branch', location: 'Coast Hub' },
        script: '',
        oneLiner: '',
        loading: false,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
        configure: {
          interfaces: [],
          interfacesLoading: false,
          interfacesError: null,
          selectedPorts: [],
          antiShare: false,
          submitting: false,
          submitError: null,
        },
        readiness: {
          status: 'done',
          result: { status: 'online', ready: true, message: 'All 5 checks passed' },
          error: null,
        },
      },
      portalCopiedSource: null,
    })
    vi.mocked(useRouterFleet).mockReturnValue(step4Fleet)
    rerender(<RoutersManagement />)

    const wizardDialog = screen.getByRole('dialog')
    expect(
      within(wizardDialog).getByText('https://wifi.majal.test/?routerId=router-2')
    ).toBeInTheDocument()
    fireEvent.click(within(wizardDialog).getByRole('button', { name: /copy link/i }))
    await waitFor(() => {
      expect(step4Fleet.copyPortalUrl).toHaveBeenCalledWith(
        'https://wifi.majal.test/?routerId=router-2',
        'wizard'
      )
      expect(toast.success).toHaveBeenCalledWith('Captive Portal link copied to clipboard')
    })
  })

  it('shows Resume setup on pending and unconfigured routers and Reconfigure on configured routers', async () => {
    const pendingRouter: Router = {
      ...sampleRouters[0],
      id: 'r-pend',
      name: 'Pending Gate',
      provisioningStatus: 'pending',
      configuredAt: null,
    }
    const unconfiguredRouter: Router = {
      ...sampleRouters[0],
      id: 'r-unconf',
      name: 'Unconfigured Gate',
      provisioningStatus: 'unconfigured',
      tunnelConnected: true,
      configuredAt: null,
    }
    const configuredRouter: Router = {
      ...sampleRouters[0],
      id: 'r-conf',
      name: 'Configured Gate',
      provisioningStatus: 'online',
      hotspotPorts: ['ether2'],
      antiShare: true,
      configuredAt: '2026-12-01T00:00:00.000Z',
    }
    const offlineUnconfiguredRouter: Router = {
      ...sampleRouters[0],
      id: 'r-off',
      name: 'Offline Gate',
      provisioningStatus: 'offline',
      configuredAt: null,
    }

    const resumeSetup = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, script: '/ip', oneLiner: '/tool' })
      .mockResolvedValueOnce({ ok: true, interfaces: [] })
    const reconfigureRouter = vi.fn().mockResolvedValueOnce({ ok: true, interfaces: [] })

    const fleet = createMockFleetHook({
      resumeSetup,
      reconfigureRouter,
      rows: [
        makeRow(pendingRouter, 'pending'),
        makeRow(unconfiguredRouter, 'unconfigured'),
        makeRow(configuredRouter, 'online'),
        makeRow(offlineUnconfiguredRouter, 'offline'),
      ],
    })
    vi.mocked(useRouterFleet).mockReturnValue(fleet)

    render(<RoutersManagement />)

    const pendingRow = screen.getByText('Pending Gate').closest('tr')!
    const unconfRow = screen.getByText('Unconfigured Gate').closest('tr')!
    const confRow = screen.getByText('Configured Gate').closest('tr')!
    const offRow = screen.getByText('Offline Gate').closest('tr')!

    expect(within(pendingRow).getByRole('button', { name: /resume setup/i })).toBeInTheDocument()
    expect(within(pendingRow).queryByRole('button', { name: /reconfigure/i })).not.toBeInTheDocument()

    expect(within(unconfRow).getByRole('button', { name: /resume setup/i })).toBeInTheDocument()
    expect(within(unconfRow).queryByRole('button', { name: /reconfigure/i })).not.toBeInTheDocument()

    expect(within(confRow).getByRole('button', { name: /reconfigure/i })).toBeInTheDocument()
    expect(within(confRow).queryByRole('button', { name: /resume setup/i })).not.toBeInTheDocument()

    expect(within(offRow).queryByRole('button', { name: /resume setup/i })).not.toBeInTheDocument()
    expect(within(offRow).queryByRole('button', { name: /reconfigure/i })).not.toBeInTheDocument()

    fireEvent.click(within(pendingRow).getByRole('button', { name: /resume setup/i }))
    expect(resumeSetup).toHaveBeenNthCalledWith(1, pendingRouter)

    fireEvent.click(within(unconfRow).getByRole('button', { name: /resume setup/i }))
    expect(resumeSetup).toHaveBeenNthCalledWith(2, unconfiguredRouter)

    fireEvent.click(within(confRow).getByRole('button', { name: /reconfigure/i }))
    expect(reconfigureRouter).toHaveBeenCalledWith(configuredRouter)
  })
})
