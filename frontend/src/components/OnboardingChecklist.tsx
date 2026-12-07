import React from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight } from 'lucide-react'
import type { OnboardingStatus } from '../types'

interface OnboardingChecklistProps {
  status: OnboardingStatus | null
}

const OnboardingChecklist: React.FC<OnboardingChecklistProps> = ({ status }) => {
  if (!status || status.completed) {
    return null
  }

  const steps = [
    {
      title: 'Connect Payment Gateway',
      description: 'Add your Paystack or Bachs.io credentials so customer funds settle directly.',
      done: status.gatewayConfigured,
      href: '/admin/settings',
    },
    {
      title: 'Add & Provision Router',
      description: 'Run the one-line WireGuard script and configure your MikroTik Hotspot.',
      done: status.routerProvisioned,
      href: '/admin/routers',
    },
    {
      title: 'Create WiFi Plans',
      description: 'Set up hourly, daily, or weekly internet passes for your customers.',
      done: status.planCreated,
      href: '/admin/plans',
    },
  ]

  const completedCount = steps.filter((step) => step.done).length

  return (
    <section
      aria-label="Operator onboarding checklist"
      className="mb-6 rounded-[10px] bg-admin-surface border border-admin-border p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
            Getting Started
          </div>
          <h2 className="font-display text-base font-semibold text-admin-text">
            Complete your workspace setup
          </h2>
        </div>

        <span className="px-2.5 py-1 rounded-badge bg-admin-control border border-admin-border text-[11px] font-mono text-admin-text-secondary tabular-nums">
          {completedCount} of 3 completed
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {steps.map((step, index) => (
          <Link
            key={step.title}
            to={step.href}
            className={`group p-4 rounded-control border transition-colors flex flex-col justify-between gap-3 ${
              step.done
                ? 'bg-admin-canvas/60 border-admin-border text-admin-text-muted'
                : 'bg-admin-control border-admin-border hover:border-admin-border-strong text-admin-text'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono ${
                    step.done
                      ? 'bg-admin-accent-bg text-admin-text border border-admin-accent/40'
                      : 'bg-admin-surface text-admin-text-secondary border border-admin-border-strong'
                  }`}
                >
                  {step.done ? <Check className="w-3 h-3" /> : index + 1}
                </span>
                <span className={`text-[13px] font-medium ${step.done ? 'line-through' : ''}`}>
                  {step.title}
                </span>
              </div>
              {!step.done && (
                <ChevronRight className="w-4 h-4 text-admin-text-muted group-hover:text-admin-text transition-colors shrink-0" />
              )}
            </div>

            <p className="text-xs text-admin-text-secondary leading-relaxed">
              {step.description}
            </p>
          </Link>
        ))}
      </div>
    </section>
  )
}

export default OnboardingChecklist
