import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import OnboardingChecklist from './OnboardingChecklist'

describe('OnboardingChecklist', () => {
  it('renders all 3 guided steps with links when onboarding is incomplete', () => {
    render(
      <MemoryRouter>
        <OnboardingChecklist
          status={{
            gatewayConfigured: true,
            routerProvisioned: false,
            planCreated: false,
            completed: false,
            operatorSlug: 'campus-wifi',
          }}
        />
      </MemoryRouter>
    )

    expect(screen.getByText(/getting started/i)).toBeInTheDocument()
    expect(screen.getByText(/1 of 3 completed/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /connect payment gateway/i })).toHaveAttribute(
      'href',
      '/admin/settings'
    )
    expect(screen.getByRole('link', { name: /add & provision router/i })).toHaveAttribute(
      'href',
      '/admin/routers'
    )
    expect(screen.getByRole('link', { name: /create wifi plans/i })).toHaveAttribute(
      'href',
      '/admin/plans'
    )
  })

  it('renders nothing when onboarding is completed', () => {
    const { container } = render(
      <MemoryRouter>
        <OnboardingChecklist
          status={{
            gatewayConfigured: true,
            routerProvisioned: true,
            planCreated: true,
            completed: true,
          }}
        />
      </MemoryRouter>
    )

    expect(container.firstChild).toBeNull()
  })
})
