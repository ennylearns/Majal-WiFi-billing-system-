import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import SettingsPage from './SettingsPage'

describe('SettingsPage Component', () => {
  it('renders General section fields as read-only without Save buttons', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    )

    expect(screen.getByText(/business \/ system name/i)).toBeInTheDocument()
    expect(screen.getByText(/company name/i)).toBeInTheDocument()
    expect(screen.getByText(/support email/i)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  })

  it('renders Bachs section as read-only with masked keys and no Save button', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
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
    render(
      <MemoryRouter>
        <SettingsPage />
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

  it('does not render Security or Database section entries or panels', () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    )

    expect(screen.queryByRole('button', { name: /security/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /database/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/security settings coming soon/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/database management coming soon/i)).not.toBeInTheDocument()
  })
})
