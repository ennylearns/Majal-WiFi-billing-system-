import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Settings,
  Wifi,
  DollarSign,
  Bell,
  ArrowRight,
  Copy,
  Check,
} from 'lucide-react'

const SECTION_NAV = [
  { id: 'general', name: 'General', icon: Settings },
  { id: 'bachs', name: 'Bachs', icon: DollarSign },
  { id: 'router', name: 'Routers', icon: Wifi },
  { id: 'notifications', name: 'Notifications', icon: Bell },
] as const

type SectionId = (typeof SECTION_NAV)[number]['id']

function CopyInlineButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    navigator.clipboard?.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Copy value"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-badge bg-admin-control border border-admin-border text-[11px] font-mono text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
    >
      {copied ? <Check className="w-3 h-3 text-admin-accent" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function ActiveEnvBadge() {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-badge bg-admin-accent-bg border border-admin-accent/30 text-[11px] font-mono font-medium tracking-[0.04em] text-admin-text">
      ACTIVE (ENV)
    </span>
  )
}

const SettingsPage: React.FC = () => {
  const [active, setActive] = useState<SectionId>('general')

  const generalConfig = {
    businessName:
      import.meta.env.VITE_BUSINESS_NAME || import.meta.env.VITE_SYSTEM_NAME || 'Majal ISP',
    companyName: import.meta.env.VITE_COMPANY_NAME || 'Majal ISP Ltd',
    supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'support@majalisp.com',
    supportPhone: import.meta.env.VITE_SUPPORT_PHONE || '+2348000000000',
    timezone: import.meta.env.VITE_TIMEZONE || 'Africa/Lagos',
  }

  const bachsConfig = {
    webhookUrl: '/api/public/payment/webhook',
    apiKey: '••••••••••••••••••••••••••••••••',
    webhookSecret: '••••••••••••••••••••••••••••••••',
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
          Settings
        </h1>
        <p className="text-[13px] text-admin-text-muted mt-1">
          Environment configuration and deployment settings.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pt-2">
        <nav className="lg:col-span-3 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
          {SECTION_NAV.map((item) => {
            const Icon = item.icon
            const isActive = active === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActive(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-control text-[13px] font-medium whitespace-nowrap transition-colors border-l-2 ${
                  isActive
                    ? 'bg-admin-surface text-admin-text border-l-admin-accent'
                    : 'border-l-transparent text-admin-text-muted hover:text-admin-text hover:bg-admin-surface/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.name}
              </button>
            )
          })}
        </nav>

        <div className="lg:col-span-9">
          {active === 'general' && (
            <div className="space-y-4">
              <div className="text-xs text-admin-text-muted">
                System configuration values are read-only and sourced from deployment environment variables.
              </div>
              <div className="border-y border-admin-border divide-y divide-admin-border">
                {[
                  { id: 'businessName', label: 'Business / System Name', value: generalConfig.businessName },
                  { id: 'companyName', label: 'Company Name', value: generalConfig.companyName },
                  { id: 'supportEmail', label: 'Support Email', value: generalConfig.supportEmail },
                  { id: 'supportPhone', label: 'Support Phone', value: generalConfig.supportPhone },
                  { id: 'timezone', label: 'Timezone', value: generalConfig.timezone },
                ].map((item) => (
                  <div
                    key={item.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <span className="text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary">
                      {item.label}
                    </span>
                    <span className="font-mono text-xs text-admin-text">{item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {active === 'bachs' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-control bg-admin-accent-bg/40 border border-admin-accent/30 text-xs text-admin-text-secondary">
                Register <code className="font-mono text-admin-text">{bachsConfig.webhookUrl}</code> in your Bachs dashboard under{' '}
                <strong className="text-admin-text">Developers → Webhooks</strong>.
              </div>
              <div className="border-y border-admin-border divide-y divide-admin-border">
                <div className="py-3.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-admin-text-secondary">Webhook URL</span>
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-xs text-admin-text">
                      {bachsConfig.webhookUrl}
                    </code>
                    <CopyInlineButton value={bachsConfig.webhookUrl} />
                  </div>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-admin-text-secondary">BACHS_API_KEY</span>
                  <span className="font-mono text-xs text-admin-text-muted">
                    {bachsConfig.apiKey}
                  </span>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-admin-text-secondary">
                    BACHS_WEBHOOK_SECRET
                  </span>
                  <span className="font-mono text-xs text-admin-text-muted">
                    {bachsConfig.webhookSecret}
                  </span>
                </div>
              </div>
            </div>
          )}

          {active === 'router' && (
            <div className="border-y border-admin-border py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-display text-base font-semibold text-admin-text">
                  Router Management
                </h3>
                <p className="text-xs text-admin-text-muted max-w-md">
                  Router configuration, credentials, status diagnostics, and provisioning scripts are managed centrally under Routers.
                </p>
              </div>
              <Link
                to="/admin/routers"
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
              >
                Go to Routers Management
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          {active === 'notifications' && (
            <div className="space-y-4">
              <div className="text-xs text-admin-text-muted">
                Notification channels are configured via server environment variables.
              </div>
              <div className="border-y border-admin-border divide-y divide-admin-border">
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-admin-text">
                      Email Notifications
                    </div>
                    <div className="text-xs text-admin-text-muted">
                      Alerts sent via configured SMTP provider
                    </div>
                  </div>
                  <ActiveEnvBadge />
                </div>
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium text-admin-text">SMS Notifications</div>
                    <div className="text-xs text-admin-text-muted">
                      Alerts sent via Africa's Talking provider
                    </div>
                  </div>
                  <ActiveEnvBadge />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default SettingsPage
