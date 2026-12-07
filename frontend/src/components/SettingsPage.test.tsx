import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import type { PaymentGatewaySettings } from '../types'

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
      paystack: '/api/payments/webhook/op-123/paystack',
      bachs: '/api/payments/webhook/op-123/bachs',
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
  }
}

describe('SettingsPage Component', () => {
  it('renders General section fields as read-only without Save buttons', () => {
    render(
      <MemoryRouter>
        <SettingsPage endpoints={createFakeEndpoints()} />
      </MemoryRouter>
    )

    expect(screen.getByText(/business \/ system name/i)).toBeInTheDocument()
    expect(screen.getByText(/company name/i)).toBeInTheDocument()
    expect(screen.getByText(/support email/i)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('renders Payment Gateway tab with Paystack/Bachs toggle, masked last-4, Test Connection, and tenant webhook URL', async () => {
    const endpoints = createFakeEndpoints()
    render(
      <MemoryRouter>
        <SettingsPage endpoints={endpoints} />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /payment gateway/i }))

    await waitFor(() => {
      expect(screen.getByText('Configured')).toBeInTheDocument()
    })

    expect(screen.getByText(/••••9876/)).toBeInTheDocument()
    expect(screen.getByText('/api/payments/webhook/op-123/paystack')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /test connection/i }))
    await waitFor(() => {
      expect(endpoints.testPaymentGatewayConnection).toHaveBeenCalled()
      expect(screen.getByText('Paystack connection verified')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /bachs\.io/i }))
    expect(screen.getByText('/api/payments/webhook/op-123/bachs')).toBeInTheDocument()
    expect(screen.getByLabelText(/bachs api key/i)).toBeInTheDocument()
  })

  it('saves updated gateway credentials via updatePaymentGatewaySettings', async () => {
    const endpoints = createFakeEndpoints({
      provider: null,
      isConfigured: false,
      paystack: {
        publicKey: null,
        secretKey: { isConfigured: false, last4: null, masked: null },
      },
    })

    render(
      <MemoryRouter>
        <SettingsPage endpoints={endpoints} />
      </MemoryRouter>
    )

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
    render(
      <MemoryRouter>
        <SettingsPage endpoints={createFakeEndpoints()} />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /routers/i }))

    const navLink = screen.getByRole('link', { name: /routers/i })
    expect(navLink).toHaveAttribute('href', '/admin/routers')

    expect(screen.queryByLabelText(/router ip address/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/api port/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /test connection/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('does not render Security or Database section entries or panels', () => {
    render(
      <MemoryRouter>
        <SettingsPage endpoints={createFakeEndpoints()} />
      </MemoryRouter>
    )

    expect(screen.queryByRole('button', { name: /security/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /database/i })).not.toBeInTheDocument()
  })
})
