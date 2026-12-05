import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ProvisioningWizardModal from './ProvisioningWizardModal'
import type { ProvisioningWizardState, RouterFormValues } from '../modules/router-fleet'

describe('ProvisioningWizardModal', () => {
  const emptyForm: RouterFormValues = {
    name: '',
    location: '',
    host: '',
    port: '8728',
    username: 'admin',
    password: '',
  }

  const baseWizard: ProvisioningWizardState = {
    open: true,
    step: 'identify',
    router: null,
    script: '',
    oneLiner: '',
    loading: false,
    error: null,
    submitError: null,
    copiedTarget: null,
    checkIn: {
      status: 'waiting',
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
      status: 'idle',
      result: null,
      error: null,
    },
  }

  const mockRouter = {
    id: 'router-123',
    name: 'Mombasa Gateway',
    location: 'Mombasa Port',
  }

  const sampleScript = `/system/identity set name="Mombasa Gateway"
/interface/wireguard add name="wg-majal" listen-port=13231`

  const sampleOneLiner =
    '/tool fetch mode=https check-certificate=no url="https://api.majal.test/api/public/provision/tok123" dst-path=majal-provision.rsc;:delay 2s;/import majal-provision.rsc'

  const baseProps = {
    wizard: baseWizard,
    formValues: emptyForm,
    showAdvancedSettings: false,
    submitting: false,
    onClose: vi.fn(),
    onFieldChange: vi.fn(),
    onToggleAdvanced: vi.fn(),
    onSubmitIdentify: vi.fn(),
    onRetry: vi.fn(),
    onCopy: vi.fn(),
    onContinue: vi.fn(),
    onRetryInterfaces: vi.fn(),
    onTogglePort: vi.fn(),
    onToggleAntiShare: vi.fn(),
    onFinishSetup: vi.fn(),
    onRerunReadiness: vi.fn(),
    onAddAnother: vi.fn(),
    onGoToRouter: vi.fn(),
  }

  it('does not render when wizard is closed', () => {
    const { container } = render(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{ ...baseWizard, open: false }}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders 4-step indicator and Step 1 Identify form with required name/location and collapsible advanced settings', () => {
    const onFieldChange = vi.fn()
    const onToggleAdvanced = vi.fn()
    const onSubmitIdentify = vi.fn()

    const { rerender } = render(
      <ProvisioningWizardModal
        {...baseProps}
        formValues={{ ...emptyForm, name: 'Kisumu Hub', location: 'Kisumu CBD' }}
        onFieldChange={onFieldChange}
        onToggleAdvanced={onToggleAdvanced}
        onSubmitIdentify={onSubmitIdentify}
      />
    )

    expect(screen.getByText('Identify')).toBeInTheDocument()
    expect(screen.getByText('Provision')).toBeInTheDocument()
    expect(screen.getByText('Configure')).toBeInTheDocument()
    expect(screen.getByText('Done')).toBeInTheDocument()

    expect(screen.getByLabelText(/router name/i)).toBeRequired()
    expect(screen.getByLabelText(/location/i)).toBeRequired()
    expect(screen.queryByLabelText(/host \/ ip/i)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/router name/i), { target: { value: 'Kisumu Edge' } })
    expect(onFieldChange).toHaveBeenCalledWith('name', 'Kisumu Edge')

    fireEvent.click(screen.getByRole('button', { name: /advanced network settings/i }))
    expect(onToggleAdvanced).toHaveBeenCalledTimes(1)

    fireEvent.submit(screen.getByRole('button', { name: /create & continue/i }).closest('form')!)
    expect(onSubmitIdentify).toHaveBeenCalledTimes(1)

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{ ...baseWizard, submitError: 'Router name is required' }}
        showAdvancedSettings={true}
      />
    )
    expect(screen.getByLabelText(/host \/ ip/i)).toBeInTheDocument()
    expect(screen.getByText('Router name is required')).toBeInTheDocument()
  })

  it('renders Step 2 Provision with 1-liner, fallback script, device-mode v7.17+ recovery callout, and Continue gating', () => {
    const onCopy = vi.fn()
    const onContinue = vi.fn()
    const onRetry = vi.fn()
    const onClose = vi.fn()

    const { rerender } = render(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'provision',
          router: mockRouter,
          loading: true,
        }}
        onRetry={onRetry}
      />
    )

    expect(screen.getByText(/Mombasa Gateway/i)).toBeInTheDocument()
    expect(screen.getByText(/Loading provisioning script/i)).toBeInTheDocument()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'provision',
          router: mockRouter,
          error: 'Script fetch failed',
        }}
        onRetry={onRetry}
      />
    )
    expect(screen.getByText('Script fetch failed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'provision',
          router: mockRouter,
          script: sampleScript,
          oneLiner: sampleOneLiner,
          checkIn: {
            status: 'waiting',
            diagnosticStatus: 'tunnel_offline',
            message: 'WireGuard tunnel offline (no recent handshake from router)',
          },
        }}
        onClose={onClose}
        onCopy={onCopy}
        onContinue={onContinue}
      />
    )

    expect(screen.getByText(sampleOneLiner)).toBeInTheDocument()
    expect(screen.getByText(/RouterOS v7\.17\+/i)).toBeInTheDocument()
    expect(screen.getByText('/system device-mode update mode=advanced')).toBeInTheDocument()
    expect(screen.getByText(/10 seconds|10-second/i)).toBeInTheDocument()
    expect(screen.getByText(/Waiting for router check-in/i)).toBeInTheDocument()
    expect(screen.queryByText(/\/system\/identity set/i)).not.toBeInTheDocument()

    const continueBtn = screen.getByRole('button', { name: /^continue$/i })
    expect(continueBtn).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: /generated routeros v7 script/i }))
    expect(screen.getByText(/\/system\/identity set/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /copy command/i }))
    fireEvent.click(screen.getByRole('button', { name: /copy script/i }))
    expect(onCopy).toHaveBeenNthCalledWith(1, 'command')
    expect(onCopy).toHaveBeenNthCalledWith(2, 'script')

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'provision',
          router: mockRouter,
          script: sampleScript,
          oneLiner: sampleOneLiner,
          copiedTarget: 'command',
          checkIn: {
            status: 'connected',
            diagnosticStatus: 'online',
            message: 'Router connected successfully',
          },
        }}
        onClose={onClose}
        onCopy={onCopy}
        onContinue={onContinue}
      />
    )

    expect(screen.getByText(/^Connected$/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /copied!/i })).toBeInTheDocument()
    const unlockedContinue = screen.getByRole('button', { name: /^continue$/i })
    expect(unlockedContinue).toBeEnabled()
    fireEvent.click(unlockedContinue)
    expect(onContinue).toHaveBeenCalledTimes(1)

    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /^close$/i })[0])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders Step 3 Configure with interface discovery, WAN lockout guard, overwrite warning, Anti-Share switch, and Finish setup gating, plus Step 4 placeholder', () => {
    const onRetryInterfaces = vi.fn()
    const onTogglePort = vi.fn()
    const onToggleAntiShare = vi.fn()
    const onFinishSetup = vi.fn()
    const onClose = vi.fn()

    const { rerender } = render(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          configure: {
            ...baseWizard.configure,
            interfacesLoading: true,
          },
        }}
        onRetryInterfaces={onRetryInterfaces}
        onClose={onClose}
      />
    )

    expect(screen.getByRole('heading', { name: /configure hotspot/i })).toBeInTheDocument()
    expect(screen.getByText(/inspecting live router interfaces/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /finish setup/i })).toBeDisabled()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          configure: {
            ...baseWizard.configure,
            interfacesError: 'RouterOS API unreachable',
          },
        }}
        onRetryInterfaces={onRetryInterfaces}
        onClose={onClose}
      />
    )

    expect(screen.getByText('RouterOS API unreachable')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(onRetryInterfaces).toHaveBeenCalledTimes(1)

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          configure: {
            ...baseWizard.configure,
            interfaces: [
              { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
              { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
              { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
            ],
            selectedPorts: [],
            antiShare: false,
          },
        }}
        onTogglePort={onTogglePort}
        onToggleAntiShare={onToggleAntiShare}
        onFinishSetup={onFinishSetup}
        onClose={onClose}
      />
    )

    expect(screen.getByText(/select user-facing interfaces/i)).toBeInTheDocument()
    expect(screen.getByText(/select at least one user-facing port to continue/i)).toBeInTheDocument()
    expect(screen.getByText(/overwrites prior/i)).toBeInTheDocument()
    expect(screen.getByText('WAN')).toBeInTheDocument()
    expect(screen.getAllByText('Up').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Down')).toBeInTheDocument()

    const wanCheckbox = screen.getByRole('checkbox', { name: /ether1/i })
    expect(wanCheckbox).toBeDisabled()

    const ether2Checkbox = screen.getByRole('checkbox', { name: /ether2/i })
    expect(ether2Checkbox).toBeEnabled()
    fireEvent.click(ether2Checkbox)
    expect(onTogglePort).toHaveBeenCalledWith('ether2')

    const antiShareSwitch = screen.getByRole('switch', { name: /anti-share/i })
    expect(antiShareSwitch).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(antiShareSwitch)
    expect(onToggleAntiShare).toHaveBeenCalledWith(true)

    expect(screen.getByRole('button', { name: /finish setup/i })).toBeDisabled()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          configure: {
            ...baseWizard.configure,
            interfaces: [
              { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
              { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
            ],
            selectedPorts: ['ether2'],
            antiShare: true,
          },
        }}
        onTogglePort={onTogglePort}
        onToggleAntiShare={onToggleAntiShare}
        onFinishSetup={onFinishSetup}
        onClose={onClose}
      />
    )

    const finishBtn = screen.getByRole('button', { name: /finish setup/i })
    expect(finishBtn).toBeEnabled()
    fireEvent.click(finishBtn)
    expect(onFinishSetup).toHaveBeenCalledTimes(1)

    const onRerunReadiness = vi.fn()
    const onAddAnother = vi.fn()
    const onGoToRouter = vi.fn()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'done',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          readiness: {
            status: 'checking',
            result: null,
            error: null,
          },
        }}
        onRerunReadiness={onRerunReadiness}
        onAddAnother={onAddAnother}
        onGoToRouter={onGoToRouter}
        onClose={onClose}
      />
    )

    expect(screen.getByText(/running router readiness checks/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /run again/i })).toBeDisabled()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'done',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
          readiness: {
            status: 'done',
            error: null,
            result: {
              status: 'unconfigured',
              ready: false,
              boardModel: 'hAP ax^2',
              routerOsVersion: '7.16.2 (stable)',
              message: 'login.html does not match',
              checks: {
                tunnel: { passed: true, detail: 'WireGuard tunnel active' },
                api: {
                  passed: true,
                  detail: 'Connected to hAP ax^2 (RouterOS 7.16.2 (stable))',
                  boardModel: 'hAP ax^2',
                  routerOsVersion: '7.16.2 (stable)',
                },
                hotspot: { passed: true, detail: 'majal-hotspot active on bridge-majal-hotspot' },
                redirect: { passed: true, detail: 'Walled garden configured' },
                loginPage: { passed: false, detail: 'login.html does not match' },
              },
            },
          },
        }}
        onRerunReadiness={onRerunReadiness}
        onAddAnother={onAddAnother}
        onGoToRouter={onGoToRouter}
        onClose={onClose}
      />
    )

    expect(screen.getByText('WireGuard Tunnel')).toBeInTheDocument()
    expect(screen.getByText('RouterOS API')).toBeInTheDocument()
    expect(screen.getByText('Hotspot')).toBeInTheDocument()
    expect(screen.getByText('Captive Portal Redirect')).toBeInTheDocument()
    expect(screen.getByText('Login Page')).toBeInTheDocument()
    expect(screen.getAllByText(/hAP ax\^2/i).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/7\.16\.2 \(stable\)/i).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Pass')).toHaveLength(4)
    expect(screen.getAllByText('Fail')).toHaveLength(1)

    const rerunBtn = screen.getByRole('button', { name: /run again/i })
    expect(rerunBtn).toBeEnabled()
    fireEvent.click(rerunBtn)
    expect(onRerunReadiness).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /add another/i }))
    expect(onAddAnother).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /go to router/i }))
    expect(onGoToRouter).toHaveBeenCalledTimes(1)
  })

  it('renders Step 4 Captive Portal link, Copy link, Open portal, QRCodeCanvas, Download PNG, and Print', () => {
    const onCopyPortalUrl = vi.fn()
    const portalUrl = 'https://wifi.majal.test/?routerId=router-123'
    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,ZmFrZQ==')
    const clickedAnchors: Array<{ download: string; href: string }> = []
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedAnchors.push({ download: this.download, href: this.href })
      })
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {})
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)

    try {
      const doneWizard: ProvisioningWizardState = {
        ...baseWizard,
        step: 'done',
        router: mockRouter,
        readiness: {
          status: 'done',
          error: null,
          result: {
            status: 'online',
            ready: true,
            message: 'All 5 checks passed',
          },
        },
      }

      const { container, rerender } = render(
        <ProvisioningWizardModal
          {...baseProps}
          wizard={doneWizard}
          portalUrl={portalUrl}
          portalCopied={false}
          onCopyPortalUrl={onCopyPortalUrl}
        />
      )

      expect(screen.getByText(portalUrl)).toBeInTheDocument()

      const openLink = screen.getByRole('link', { name: /open portal/i })
      expect(openLink).toHaveAttribute('href', portalUrl)
      expect(openLink).toHaveAttribute('target', '_blank')
      expect(openLink).toHaveAttribute('rel', 'noopener noreferrer')

      const canvas = container.querySelector('canvas')
      expect(canvas).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /copy link/i }))
      expect(onCopyPortalUrl).toHaveBeenCalledWith(portalUrl)

      fireEvent.click(screen.getByRole('button', { name: /download png/i }))
      expect(toDataUrlSpy).toHaveBeenCalledWith('image/png')
      expect(anchorClickSpy).toHaveBeenCalledTimes(1)
      expect(clickedAnchors).toEqual([
        {
          download: 'majal-portal-mombasa-gateway.png',
          href: 'data:image/png;base64,ZmFrZQ==',
        },
      ])

      const createdLinks = Array.from(document.querySelectorAll('a[download]'))
      expect(createdLinks).toHaveLength(0)

      fireEvent.click(screen.getByRole('button', { name: /print/i }))
      expect(printSpy).toHaveBeenCalledTimes(1)

      const popupDoc = {
        write: vi.fn(),
        close: vi.fn(),
      }
      const popupWin = {
        document: popupDoc,
        focus: vi.fn(),
        print: vi.fn(),
      } as unknown as Window
      openSpy.mockReturnValueOnce(popupWin)
      fireEvent.click(screen.getByRole('button', { name: /print/i }))
      expect(popupDoc.write).toHaveBeenCalledTimes(1)
      expect(popupDoc.write.mock.calls[0][0]).toContain('Mombasa Gateway')
      expect(popupDoc.write.mock.calls[0][0]).toContain(portalUrl)
      expect(popupDoc.write.mock.calls[0][0]).toContain('data:image/png;base64,ZmFrZQ==')
      expect(popupDoc.close).toHaveBeenCalledTimes(1)
      expect(popupWin.focus).toHaveBeenCalledTimes(1)
      expect(popupWin.print).toHaveBeenCalledTimes(1)

      rerender(
        <ProvisioningWizardModal
          {...baseProps}
          wizard={doneWizard}
          portalUrl={portalUrl}
          portalCopied={true}
          onCopyPortalUrl={onCopyPortalUrl}
        />
      )
      expect(screen.getByRole('button', { name: /copied!/i })).toBeInTheDocument()
    } finally {
      openSpy.mockRestore()
      printSpy.mockRestore()
      anchorClickSpy.mockRestore()
      toDataUrlSpy.mockRestore()
    }
  })

  it('reflects reconfigure mode cleanly in header, stepper, and Step 3/4 navigation', () => {
    const { rerender } = render(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          mode: 'reconfigure',
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Router provisioned' },
          configure: {
            ...baseWizard.configure,
            interfaces: [
              { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
              { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge-majal-hotspot' },
              { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: 'bridge-majal-hotspot' },
            ],
            selectedPorts: ['ether2', 'wlan1'],
            antiShare: true,
          },
        }}
      />
    )

    expect(screen.getByRole('heading', { name: /reconfigure router/i })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: /provisioning steps/i })
    const configureStep = within(nav).getByText('Configure').closest('[aria-current]')
    expect(configureStep).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /ether2/i })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /wlan1/i })).toBeChecked()
    expect(screen.getByRole('switch', { name: /anti-share/i })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: /finish setup/i })).toBeEnabled()

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          mode: 'reconfigure',
          step: 'done',
          router: mockRouter,
          readiness: {
            status: 'done',
            error: null,
            result: {
              status: 'online',
              ready: true,
              message: 'All 5 checks passed',
            },
          },
        }}
      />
    )

    expect(screen.queryByRole('button', { name: /add another/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /go to router/i })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /close/i })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(screen.queryByText('Close')).not.toBeInTheDocument()
  })
})
