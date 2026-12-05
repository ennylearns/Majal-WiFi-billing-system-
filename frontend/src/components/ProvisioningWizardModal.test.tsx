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

  it('renders clean placeholders for Step 3 Configure and Step 4 Done', () => {
    const onContinue = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'configure',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
        }}
        onContinue={onContinue}
        onClose={onClose}
      />
    )

    expect(screen.getByRole('heading', { name: /configure hotspot/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^continue$/i }))
    expect(onContinue).toHaveBeenCalledTimes(1)

    rerender(
      <ProvisioningWizardModal
        {...baseProps}
        wizard={{
          ...baseWizard,
          step: 'done',
          router: mockRouter,
          checkIn: { status: 'connected', diagnosticStatus: 'online', message: 'Connected' },
        }}
        onContinue={onContinue}
        onClose={onClose}
      />
    )

    expect(screen.getByRole('heading', { name: /router ready/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
