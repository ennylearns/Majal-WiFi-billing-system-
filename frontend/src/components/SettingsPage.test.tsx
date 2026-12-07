import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { createOperatorSettingsModule } from '../modules/operator-settings'
import type { OperatorSettings, OperatorSettingsTransport } from '../modules/operator-settings'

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

describe('SettingsPage Component', () => {
  it('renders live General / Branding form, portal URL, and saves changes', async () => {
    const { mod, transport } = createFakeSettingsModule()
    render(
      <MemoryRouter>
        <SettingsPage settingsModule={mod} />
      </MemoryRouter>
    )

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
    render(
      <MemoryRouter>
        <SettingsPage settingsModule={mod} />
      </MemoryRouter>
    )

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

  it('renders Bachs section as read-only with masked keys and no Save button', () => {
    const { mod } = createFakeSettingsModule()
    render(
      <MemoryRouter>
        <SettingsPage settingsModule={mod} />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /bachs/i }))

    expect(screen.getByText('BACHS_API_KEY')).toBeInTheDocument()
    expect(screen.getByText('BACHS_WEBHOOK_SECRET')).toBeInTheDocument()
    expect(screen.getAllByText('••••••••••••••••••••••••••••••••')).toHaveLength(2)
    expect(screen.getAllByText('/api/public/payment/webhook').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('renders Router section linking to /admin/routers with no form or Test Connection button', () => {
    const { mod } = createFakeSettingsModule()
    render(
      <MemoryRouter>
        <SettingsPage settingsModule={mod} />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /routers/i }))

    const navLink = screen.getByRole('link', { name: /routers/i })
    expect(navLink).toHaveAttribute('href', '/admin/routers')

    expect(screen.queryByLabelText(/router ip address/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/api port/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/username/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /test connection/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })
})
