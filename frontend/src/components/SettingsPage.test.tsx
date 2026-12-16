import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { createRuntime, RuntimeProvider } from '../runtime'
import { resolveWebhookUrl } from '../utils/webhookUrl'
import type { PaymentGatewaySettings } from '../types'
import { createOperatorSettingsModule } from '../modules/operator-settings'
import type { OperatorSettings, OperatorSettingsTransport } from '../modules/operator-settings'

function createFakeEndpoints(initial?: Partial<PaymentGatewaySettings>) {
  const settings: PaymentGatewaySettings = {
    operatorId: 'op-123',
    provider: 'PAYSTACK',
    isConfigured: true,
    paystack: {
      publicKey: 'pk_test_abc123',
      secretKey: { isConfigured: true, last4: '9876', masked: '••••9876' },
    },
    bachs: {
      apiKey: { isConfigured: false, last4: null, masked: null },
      webhookSecret: { isConfigured: false, last4: null, masked: null },
    },
    webhookUrls: {
      paystack: 'https://mvisp.tech/api/payments/webhook/op-123/paystack',
      bachs: 'https://mvisp.tech/api/payments/webhook/op-123/bachs',
    },
    ...initial,
  }

  return {
    getPaymentGatewaySettings: vi.fn().mockResolvedValue(settings),
    updatePaymentGatewaySettings: vi.fn().mockResolvedValue(settings),
    testPaymentGatewayConnection: vi.fn().mockResolvedValue({
      ok: true,
      message: 'Paystack connection verified',
    }),
    getBillingSummary: vi.fn().mockResolvedValue({
      operatorId: 'op-123',
      status: 'TRIAL',
      billingExempt: false,
      subscriptionStatus: 'TRIAL',
      trialEndsAt: '2026-06-08T00:00:00.000Z',
      subscriptionExpiresAt: null,
      graceEndsAt: null,
      routerCount: 2,
      maxRouters: 5,
      priceNgn: 8000,
      periodDays: 30,
      payments: [],
    }),
    initiateBillingCheckout: vi.fn().mockResolvedValue({
      subscriptionPaymentId: 'sub-pay-1',
      reference: 'plat_ref_1',
      authorizationUrl: 'https://checkout.bachs.io/plat_ref_1',
      amount: 8000,
      periodDays: 30,
    }),
  }
}

function createFakeSettingsModule(overrides?: Partial<OperatorSettings>) {
  let current: OperatorSettings = {
    id: 'op-1',
    name: 'Alpha WiFi',
    slug: 'alpha-wifi',
    supportPhone: '+2348011111111',
    logoUrl: null,
    freeTrialEnabled: true,
    freeTrialDurationMinutes: 10,
    ...overrides,
  }

  const transport: OperatorSettingsTransport = {
    getSettings: vi.fn(async () => current),
    updateSettings: vi.fn(async (input) => {
      current = {
        ...current,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.supportPhone !== undefined ? { supportPhone: input.supportPhone } : {}),
        ...(input.freeTrialEnabled !== undefined
          ? { freeTrialEnabled: input.freeTrialEnabled }
          : {}),
        ...(input.freeTrialDurationMinutes !== undefined
          ? { freeTrialDurationMinutes: input.freeTrialDurationMinutes }
          : {}),
      }
      return current
    }),
    uploadLogo: vi.fn(async () => {
      current = { ...current, logoUrl: 'https://cdn.example.com/alpha-logo.png' }
      return { logoUrl: current.logoUrl, operator: current }
    }),
  }

  const mod = createOperatorSettingsModule({
    transport,
    notifier: vi.fn(),
    readFileAsDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,AAAA'),
  })

  return { mod, transport }
}

function createTestRuntime() {
  return createRuntime({
    transport: async () => ({ status: 200, data: { success: true, data: {} } }),
    storage: {
      read: () => ({ token: null, userJson: null, lastVerifiedRaw: null }),
      write: () => {},
      clear: () => {},
    },
    clock: { now: () => 1_700_000_000_000 },
  })
}

function renderSettingsPage(
  ui: React.ReactElement,
  initialEntries?: string[],
  strict = false
) {
  const runtime = createTestRuntime()
  const content = (
    <RuntimeProvider runtime={runtime}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </RuntimeProvider>
  )
  return render(strict ? <React.StrictMode>{content}</React.StrictMode> : content)
}

describe('SettingsPage Component', () => {
  it('renders live General / Branding form, portal URL, and saves changes', async () => {
    const { mod, transport } = createFakeSettingsModule()
    renderSettingsPage(<SettingsPage settingsModule={mod} endpoints={createFakeEndpoints()} />)

    const nameInput = await screen.findByLabelText(/business name/i)
    expect(nameInput).toHaveValue('Alpha WiFi')
    expect(screen.getByTestId('operator-portal-url').textContent).toContain('/p/alpha-wifi')

    fireEvent.change(nameInput, { target: { value: 'Alpha Fiber' } })
    fireEvent.change(screen.getByLabelText(/support phone/i), {
      target: { value: '+2348099999999' },
    })
    fireEvent.change(screen.getByLabelText(/free trial duration/i), {
      target: { value: '20' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(transport.updateSettings).toHaveBeenCalledWith({
        name: 'Alpha Fiber',
        supportPhone: '+2348099999999',
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 20,
      })
    })
  })

  it('uploads operator logo and renders preview', async () => {
    const { mod, transport } = createFakeSettingsModule()
    renderSettingsPage(<SettingsPage settingsModule={mod} />)

    await screen.findByLabelText(/business name/i)
    const fileInput = screen.getByLabelText(/upload logo/i)
    const file = new File(['png-bytes'], 'logo.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(transport.uploadLogo).toHaveBeenCalled()
    })
    const img = await screen.findByRole('img', { name: 'Alpha WiFi' })
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/alpha-logo.png')
  })

  it('renders Payment Gateway tab with Paystack/Bachs toggle, masked last-4, Test Connection, and tenant webhook URL', async () => {
    const { mod } = createFakeSettingsModule()
    const endpoints = createFakeEndpoints()
    renderSettingsPage(<SettingsPage settingsModule={mod} endpoints={endpoints} />)

    fireEvent.click(screen.getByRole('button', { name: /payment gateway/i }))

    await waitFor(() => {
      expect(screen.getByText('Configured')).toBeInTheDocument()
    })

    expect(screen.getByText(/••••9876/)).toBeInTheDocument()
    expect(screen.getByText('https://mvisp.tech/api/payments/webhook/op-123/paystack')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /test connection/i }))
    await waitFor(() => {
      expect(endpoints.testPaymentGatewayConnection).toHaveBeenCalled()
      expect(screen.getByText('Paystack connection verified')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /bachs\.io/i }))
    expect(screen.getByText('https://mvisp.tech/api/payments/webhook/op-123/bachs')).toBeInTheDocument()
    expect(screen.getByLabelText(/bachs api key/i)).toBeInTheDocument()
  })

  it('resolves relative webhook paths against backend API origin when full URL is not returned', () => {
    expect(
      resolveWebhookUrl('/api/payments/webhook/op-123/paystack', 'https://mvisp.tech/api')
    ).toBe('https://mvisp.tech/api/payments/webhook/op-123/paystack')
    expect(
      resolveWebhookUrl('https://mvisp.tech/api/payments/webhook/op-123/bachs', 'https://other.test/api')
    ).toBe('https://mvisp.tech/api/payments/webhook/op-123/bachs')
    expect(resolveWebhookUrl('/api/payments/webhook/op-123/paystack', '/api')).toBe(
      '/api/payments/webhook/op-123/paystack'
    )
  })

  it('saves updated gateway credentials via updatePaymentGatewaySettings', async () => {
    const { mod } = createFakeSettingsModule()
    const endpoints = createFakeEndpoints({
      provider: null,
      isConfigured: false,
      paystack: {
        publicKey: null,
        secretKey: { isConfigured: false, last4: null, masked: null },
      },
    })

    renderSettingsPage(<SettingsPage settingsModule={mod} endpoints={endpoints} />)

    fireEvent.click(screen.getByRole('button', { name: /payment gateway/i }))
    await waitFor(() => {
      expect(screen.getByLabelText(/paystack public key/i)).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText(/paystack public key/i), {
      target: { value: 'pk_test_new_1111' },
    })
    fireEvent.change(screen.getByLabelText(/paystack secret key/i), {
      target: { value: 'sk_test_new_2222' },
    })
    fireEvent.click(screen.getByRole('button', { name: /save gateway settings/i }))

    await waitFor(() => {
      expect(endpoints.updatePaymentGatewaySettings).toHaveBeenCalledWith({
        provider: 'PAYSTACK',
        paystack: {
          publicKey: 'pk_test_new_1111',
          secretKey: 'sk_test_new_2222',
        },
      })
    })
  })

  it('renders Router section linking to /admin/routers with no form or Test Connection button', () => {
    const { mod } = createFakeSettingsModule()
    renderSettingsPage(<SettingsPage settingsModule={mod} endpoints={createFakeEndpoints()} />)

    fireEvent.click(screen.getByRole('button', { name: /routers/i }))

    const navLink = screen.getByRole('link', { name: /routers/i })
    expect(navLink).toHaveAttribute('href', '/admin/routers')

    expect(screen.queryByLabelText(/router ip address/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/api port/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /test connection/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })
  it('does not render Security or Database section entries or panels', () => {
    const { mod } = createFakeSettingsModule()
    renderSettingsPage(<SettingsPage settingsModule={mod} endpoints={createFakeEndpoints()} />)

    expect(screen.queryByRole('button', { name: /security/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /database/i })).not.toBeInTheDocument()
  })

  it('renders Billing tab via ?tab=billing with status badge, router quota, and Renew ₦8,000 / 30 Days checkout', async () => {
    const { mod } = createFakeSettingsModule()
    const endpoints = createFakeEndpoints()
    endpoints.getBillingSummary = vi.fn().mockResolvedValue({
      operatorId: 'op-123',
      status: 'SOFT_LOCKED',
      billingExempt: false,
      subscriptionStatus: 'SOFT_LOCKED',
      trialEndsAt: '2026-06-08T00:00:00.000Z',
      subscriptionExpiresAt: null,
      graceEndsAt: '2026-06-11T00:00:00.000Z',
      routerCount: 3,
      maxRouters: 5,
      priceNgn: 8000,
      periodDays: 30,
      payments: [
        {
          id: 'sp-1',
          operatorId: 'op-123',
          amount: 8000,
          status: 'PENDING',
          providerReference: 'ref_1',
          periodDays: 30,
          createdAt: '2026-06-11T10:00:00.000Z',
        },
      ],
    })

    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    renderSettingsPage(
      <SettingsPage settingsModule={mod} endpoints={endpoints} />,
      ['/admin/settings?tab=billing']
    )

    expect(await screen.findByText('SOFT_LOCKED')).toBeInTheDocument()
    expect(screen.getByText('3 / 5')).toBeInTheDocument()
    expect(screen.getByText(/subscription is soft-locked/i)).toBeInTheDocument()

    const renewBtn = screen.getByRole('button', { name: /renew ₦8,000 \/ 30 days/i })
    fireEvent.click(renewBtn)

    await waitFor(() => {
      expect(endpoints.initiateBillingCheckout).toHaveBeenCalled()
      expect(openSpy).toHaveBeenCalledWith(
        'https://checkout.bachs.io/plat_ref_1',
        '_blank',
        'noopener,noreferrer'
      )
    })

    openSpy.mockRestore()
  })

  it('loads Payment Gateway tab cleanly under React.StrictMode without getting stuck loading', async () => {
    const { mod } = createFakeSettingsModule()
    const endpoints = createFakeEndpoints()
    renderSettingsPage(
      <SettingsPage settingsModule={mod} endpoints={endpoints} />,
      ['/admin/settings?tab=payment-gateway'],
      true
    )

    expect(await screen.findByText('Configured')).toBeInTheDocument()
    expect(screen.queryByText(/loading gateway settings/i)).not.toBeInTheDocument()
  })
})
