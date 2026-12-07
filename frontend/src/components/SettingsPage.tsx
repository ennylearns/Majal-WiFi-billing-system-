import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Settings,
  Wifi,
  DollarSign,
  ArrowRight,
  Copy,
  Check,
  Upload,
  Loader2,
} from 'lucide-react'
import { httpClient } from '../runtime'
import {
  createHttpOperatorSettingsTransport,
  createOperatorSettingsModule,
} from '../modules/operator-settings'
import type { OperatorSettingsModule } from '../modules/operator-settings'
import { MajalMark } from './MajalLogo'

const SECTION_NAV = [
  { id: 'general', name: 'General', icon: Settings },
  { id: 'bachs', name: 'Bachs', icon: DollarSign },
  { id: 'router', name: 'Routers', icon: Wifi },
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

export interface SettingsPageProps {
  settingsModule?: OperatorSettingsModule
}

const SettingsPage: React.FC<SettingsPageProps> = ({ settingsModule }) => {
  const [active, setActive] = useState<SectionId>('general')
  const [internalModule] = useState<OperatorSettingsModule | null>(() =>
    settingsModule
      ? null
      : createOperatorSettingsModule({
          transport: createHttpOperatorSettingsTransport(httpClient),
          notifier: (notice) => {
            if (notice.level === 'success') {
              toast.success(notice.message)
              return
            }
            toast.error(notice.message)
          },
        })
  )
  const mod = settingsModule ?? internalModule!

  useEffect(() => {
    void mod.load()
    return () => {
      if (!settingsModule) {
        mod.dispose()
      }
    }
  }, [mod, settingsModule])

  const { settings, loading, saving, uploadingLogo, error, logoError } = useSyncExternalStore(
    mod.subscribe,
    mod.getSnapshot,
    mod.getSnapshot
  )

  const [name, setName] = useState('')
  const [supportPhone, setSupportPhone] = useState('')
  const [freeTrialEnabled, setFreeTrialEnabled] = useState(true)
  const [freeTrialDurationMinutes, setFreeTrialDurationMinutes] = useState(10)

  useEffect(() => {
    if (!settings) {
      return
    }
    setName(settings.name)
    setSupportPhone(settings.supportPhone ?? '')
    setFreeTrialEnabled(settings.freeTrialEnabled)
    setFreeTrialDurationMinutes(settings.freeTrialDurationMinutes)
  }, [settings])

  const portalUrl = settings
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${settings.slug}`
    : ''

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      return
    }
    await mod.updateSettings({
      name: name.trim(),
      supportPhone: supportPhone.trim() || null,
      freeTrialEnabled,
      freeTrialDurationMinutes: Number(freeTrialDurationMinutes) || 10,
    })
  }

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) {
      return
    }
    await mod.uploadLogoFile(file)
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
          Operator branding, captive portal, and deployment settings.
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
            <div className="space-y-6">
              {loading && !settings ? (
                <div className="py-10 flex items-center gap-2 text-xs text-admin-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
                  <span>Loading operator settings…</span>
                </div>
              ) : !settings && error ? (
                <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger flex items-center justify-between gap-3">
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => void mod.load()}
                    className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSaveGeneral(e)} className="space-y-6">
                  {settings && (
                    <div className="p-4 rounded-control bg-admin-surface border border-admin-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                          Captive Portal URL
                        </div>
                        <code
                          data-testid="operator-portal-url"
                          className="font-mono text-xs text-admin-text break-all"
                        >
                          {portalUrl}
                        </code>
                      </div>
                      <CopyInlineButton value={portalUrl} />
                    </div>
                  )}

                  <div className="p-4 rounded-control bg-admin-surface border border-admin-border space-y-3">
                    <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-secondary">
                      Operator Logo
                    </div>
                    <div className="flex items-center gap-4">
                      {settings?.logoUrl ? (
                        <img
                          src={settings.logoUrl}
                          alt={settings.name}
                          className="w-12 h-12 rounded-control object-contain bg-admin-canvas border border-admin-border shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-control bg-admin-canvas border border-admin-border flex items-center justify-center shrink-0">
                          <MajalMark className="w-7 h-7" />
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border-strong text-xs font-medium text-admin-text hover:border-admin-text/40 cursor-pointer transition-colors">
                          {uploadingLogo ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{uploadingLogo ? 'Uploading…' : 'Upload logo'}</span>
                          <input
                            type="file"
                            aria-label="Upload logo"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml"
                            disabled={uploadingLogo}
                            onChange={(e) => void handleLogoChange(e)}
                            className="sr-only"
                          />
                        </label>
                        <p className="text-[11px] text-admin-text-muted">
                          PNG, JPG, WebP, or SVG up to 500KB.
                        </p>
                      </div>
                    </div>
                    {logoError && (
                      <p role="alert" className="text-xs text-admin-danger">
                        {logoError}
                      </p>
                    )}
                  </div>

                  <div className="space-y-4 border-t border-admin-border pt-5">
                    <div>
                      <label
                        htmlFor="businessName"
                        className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
                      >
                        Business Name
                      </label>
                      <input
                        id="businessName"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                        className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text focus:outline-none focus:border-admin-accent"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="supportPhone"
                        className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
                      >
                        Support Phone / WhatsApp
                      </label>
                      <input
                        id="supportPhone"
                        type="text"
                        value={supportPhone}
                        onChange={(e) => setSupportPhone(e.target.value)}
                        placeholder="+2348000000000"
                        className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text focus:outline-none focus:border-admin-accent"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <label className="flex items-center justify-between gap-3 p-3.5 rounded-control bg-admin-surface border border-admin-border cursor-pointer">
                        <div>
                          <div className="text-xs font-medium text-admin-text">
                            Enable Free Trial
                          </div>
                          <div className="text-[11px] text-admin-text-muted">
                            Allow guests to try WiFi before paying
                          </div>
                        </div>
                        <input
                          id="freeTrialEnabled"
                          type="checkbox"
                          checked={freeTrialEnabled}
                          onChange={(e) => setFreeTrialEnabled(e.target.checked)}
                          className="h-4 w-4 accent-admin-accent"
                        />
                      </label>

                      <div>
                        <label
                          htmlFor="freeTrialDurationMinutes"
                          className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
                        >
                          Free Trial Duration (minutes)
                        </label>
                        <input
                          id="freeTrialDurationMinutes"
                          type="number"
                          min={1}
                          max={1440}
                          disabled={!freeTrialEnabled}
                          value={freeTrialDurationMinutes}
                          onChange={(e) => setFreeTrialDurationMinutes(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-sm text-admin-text disabled:opacity-50 focus:outline-none focus:border-admin-accent"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={saving || !name.trim()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{saving ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                  </div>
                </form>
              )}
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
        </div>
      </div>
    </div>
  )
}

export default SettingsPage
