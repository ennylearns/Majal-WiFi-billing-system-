import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Settings,
  Wifi,
  CreditCard,
  Receipt,
  ArrowRight,
  Copy,
  Check,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react'
import { adminEndpoints, httpClient } from '../runtime'
import type { AdminEndpoints } from '../modules/http'
import type {
  OperatorBillingSummary,
  PaymentGatewaySettings,
  PaymentProvider,
  SubscriptionStatus,
} from '../types'
import {
  createHttpOperatorSettingsTransport,
  createOperatorSettingsModule,
} from '../modules/operator-settings'
import type { OperatorSettingsModule } from '../modules/operator-settings'
import { MajalMark } from './MajalLogo'

const SECTION_NAV = [
  { id: 'general', name: 'General', icon: Settings },
  { id: 'payment-gateway', name: 'Payment Gateway', icon: CreditCard },
  { id: 'billing', name: 'Billing', icon: Receipt },
  { id: 'router', name: 'Routers', icon: Wifi },
] as const

type SectionId = (typeof SECTION_NAV)[number]['id']

function getStatusBadgeClass(status: SubscriptionStatus): string {
  if (status === 'ACTIVE' || status === 'EXEMPT') {
    return 'bg-[#0E3276] text-[#EDEFEE] border-[#175CD3]/40'
  }
  if (status === 'TRIAL' || status === 'GRACE') {
    return 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
  }
  return 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'
}

function formatBillingDate(value: string | null | undefined): string {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return value
  }
}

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
      className="inline-flex items-center gap-1 px-2 py-1 rounded-badge bg-admin-control border border-admin-border text-[11px] font-mono text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors shrink-0"
    >
      {copied ? <Check className="w-3 h-3 text-admin-accent" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

export interface SettingsPageProps {
  settingsModule?: OperatorSettingsModule
  endpoints?: Pick<
    AdminEndpoints,
    | 'getPaymentGatewaySettings'
    | 'updatePaymentGatewaySettings'
    | 'testPaymentGatewayConnection'
    | 'getBillingSummary'
    | 'initiateBillingCheckout'
  >
}

const SettingsPage: React.FC<SettingsPageProps> = ({
  settingsModule,
  endpoints = adminEndpoints,
}) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTabParam = searchParams.get('tab')
  const initialSection: SectionId =
    initialTabParam === 'billing' ||
    initialTabParam === 'payment-gateway' ||
    initialTabParam === 'router'
      ? initialTabParam
      : 'general'

  const [active, setActive] = useState<SectionId>(initialSection)
  const [billingSummary, setBillingSummary] = useState<OperatorBillingSummary | null>(null)
  const [loadingBilling, setLoadingBilling] = useState(false)
  const [billingError, setBillingError] = useState<string | null>(null)
  const [initiatingCheckout, setInitiatingCheckout] = useState(false)
  const [checkoutLink, setCheckoutLink] = useState<string | null>(null)
  const [gatewaySettings, setGatewaySettings] = useState<PaymentGatewaySettings | null>(null)
  const [loadingGateway, setLoadingGateway] = useState(false)
  const [savingGateway, setSavingGateway] = useState(false)
  const [testingGateway, setTestingGateway] = useState(false)
  const [provider, setProvider] = useState<PaymentProvider>('PAYSTACK')
  const [paystackPublicKey, setPaystackPublicKey] = useState('')
  const [paystackSecretKey, setPaystackSecretKey] = useState('')
  const [bachsApiKey, setBachsApiKey] = useState('')
  const [bachsWebhookSecret, setBachsWebhookSecret] = useState('')
  const [gatewayFeedback, setGatewayFeedback] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)

  const hasLoadedGatewayRef = useRef(false)

  useEffect(() => {
    if (active !== 'payment-gateway' || hasLoadedGatewayRef.current) {
      return
    }
    hasLoadedGatewayRef.current = true
    let cancelled = false
    setLoadingGateway(true)
    endpoints
      .getPaymentGatewaySettings()
      .then((data) => {
        if (cancelled) return
        setGatewaySettings(data)
        if (data.provider) {
          setProvider(data.provider)
        }
        setPaystackPublicKey(data.paystack.publicKey ?? '')
        setLoadingGateway(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setGatewayFeedback({
          kind: 'error',
          message:
            err instanceof Error ? err.message : 'Failed to load payment gateway settings',
        })
        setLoadingGateway(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, endpoints])

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (
      tab === 'billing' ||
      tab === 'payment-gateway' ||
      tab === 'router' ||
      tab === 'general'
    ) {
      setActive(tab)
    }
  }, [searchParams])

  useEffect(() => {
    if (active !== 'billing') {
      return
    }
    let cancelled = false
    setLoadingBilling(true)
    setBillingError(null)
    endpoints
      .getBillingSummary()
      .then((data) => {
        if (cancelled) return
        setBillingSummary(data)
        setLoadingBilling(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setBillingError(err instanceof Error ? err.message : 'Failed to load billing summary')
        setLoadingBilling(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, endpoints])

  const handleSelectSection = (id: SectionId) => {
    setActive(id)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (id === 'general') {
        next.delete('tab')
      } else {
        next.set('tab', id)
      }
      return next
    })
  }

  const handleRenewSubscription = async () => {
    setInitiatingCheckout(true)
    setBillingError(null)
    try {
      const result = await endpoints.initiateBillingCheckout()
      if (result.authorizationUrl) {
        setCheckoutLink(result.authorizationUrl)
        window.open(result.authorizationUrl, '_blank', 'noopener,noreferrer')
      } else {
        toast.success(`Checkout initiated: ${result.reference}`)
      }
    } catch (err: unknown) {
      setBillingError(
        err instanceof Error ? err.message : 'Failed to initiate subscription checkout'
      )
    } finally {
      setInitiatingCheckout(false)
    }
  }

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

  const activeWebhookUrl =
    provider === 'PAYSTACK'
      ? gatewaySettings?.webhookUrls.paystack || '/api/payments/webhook/:operatorId/paystack'
      : gatewaySettings?.webhookUrls.bachs || '/api/payments/webhook/:operatorId/bachs'

  const buildPayload = () =>
    provider === 'PAYSTACK'
      ? {
          provider: 'PAYSTACK' as const,
          paystack: {
            publicKey: paystackPublicKey.trim() || undefined,
            secretKey: paystackSecretKey.trim() || undefined,
          },
        }
      : {
          provider: 'BACHS' as const,
          bachs: {
            apiKey: bachsApiKey.trim() || undefined,
            webhookSecret: bachsWebhookSecret.trim() || undefined,
          },
        }

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingGateway(true)
    setGatewayFeedback(null)
    try {
      const updated = await endpoints.updatePaymentGatewaySettings(buildPayload())
      setGatewaySettings(updated)
      setPaystackSecretKey('')
      setBachsApiKey('')
      setBachsWebhookSecret('')
      setGatewayFeedback({
        kind: 'success',
        message: `${updated.provider === 'PAYSTACK' ? 'Paystack' : 'Bachs.io'} settings saved.`,
      })
    } catch (err: unknown) {
      setGatewayFeedback({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'Failed to save payment gateway settings',
      })
    } finally {
      setSavingGateway(false)
    }
  }

  const handleTestConnection = async () => {
    setTestingGateway(true)
    setGatewayFeedback(null)
    try {
      const result = await endpoints.testPaymentGatewayConnection(buildPayload())
      setGatewayFeedback({
        kind: result.ok ? 'success' : 'error',
        message: result.message || (result.ok ? 'Connection verified' : 'Connection failed'),
      })
    } catch (err: unknown) {
      setGatewayFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Gateway connection test failed',
      })
    } finally {
      setTestingGateway(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
          Settings
        </h1>
        <p className="text-[13px] text-admin-text-muted mt-1">
          Operator branding, captive portal, and payment gateway settings.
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
                onClick={() => handleSelectSection(item.id)}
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

          {active === 'payment-gateway' && (
            <form onSubmit={handleSaveGateway} className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-admin-text">
                    Payment Gateway
                  </h2>
                  <p className="text-xs text-admin-text-muted mt-0.5">
                    Customer WiFi payments settle directly into your selected merchant account.
                  </p>
                </div>
                {gatewaySettings && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge text-[11px] font-mono uppercase tracking-[0.04em] self-start ${
                      gatewaySettings.isConfigured
                        ? 'bg-admin-accent-bg text-admin-text border border-admin-accent/40'
                        : 'bg-admin-warning-bg text-admin-warning border border-admin-warning/30'
                    }`}
                  >
                    {gatewaySettings.isConfigured ? 'Configured' : 'Not configured'}
                  </span>
                )}
              </div>

              {loadingGateway ? (
                <div className="py-8 flex items-center gap-2 text-xs text-admin-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
                  <span>Loading gateway settings…</span>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-control bg-admin-canvas border border-admin-border max-w-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setProvider('PAYSTACK')
                        setGatewayFeedback(null)
                      }}
                      aria-pressed={provider === 'PAYSTACK'}
                      className={`px-3 py-2 rounded-control text-xs font-medium transition-colors ${
                        provider === 'PAYSTACK'
                          ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                          : 'text-admin-text-muted hover:text-admin-text'
                      }`}
                    >
                      Paystack
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProvider('BACHS')
                        setGatewayFeedback(null)
                      }}
                      aria-pressed={provider === 'BACHS'}
                      className={`px-3 py-2 rounded-control text-xs font-medium transition-colors ${
                        provider === 'BACHS'
                          ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                          : 'text-admin-text-muted hover:text-admin-text'
                      }`}
                    >
                      Bachs.io
                    </button>
                  </div>

                  {provider === 'PAYSTACK' ? (
                    <div className="space-y-4 border-y border-admin-border py-5">
                      <div>
                        <label
                          htmlFor="paystack-public-key"
                          className="block text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary mb-1.5"
                        >
                          Paystack Public Key
                        </label>
                        <input
                          id="paystack-public-key"
                          type="text"
                          value={paystackPublicKey}
                          onChange={(e) => setPaystackPublicKey(e.target.value)}
                          placeholder="pk_live_..."
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="paystack-secret-key"
                            className="text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary"
                          >
                            Paystack Secret Key
                          </label>
                          {gatewaySettings?.paystack.secretKey.isConfigured && (
                            <span className="text-[11px] font-mono text-admin-text-muted">
                              Saved: {gatewaySettings.paystack.secretKey.masked}
                            </span>
                          )}
                        </div>
                        <input
                          id="paystack-secret-key"
                          type="password"
                          value={paystackSecretKey}
                          onChange={(e) => setPaystackSecretKey(e.target.value)}
                          placeholder={
                            gatewaySettings?.paystack.secretKey.isConfigured
                              ? `Leave blank to keep ${gatewaySettings.paystack.secretKey.masked}`
                              : 'sk_live_...'
                          }
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 border-y border-admin-border py-5">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="bachs-api-key"
                            className="text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary"
                          >
                            Bachs API Key
                          </label>
                          {gatewaySettings?.bachs.apiKey.isConfigured && (
                            <span className="text-[11px] font-mono text-admin-text-muted">
                              Saved: {gatewaySettings.bachs.apiKey.masked}
                            </span>
                          )}
                        </div>
                        <input
                          id="bachs-api-key"
                          type="password"
                          value={bachsApiKey}
                          onChange={(e) => setBachsApiKey(e.target.value)}
                          placeholder={
                            gatewaySettings?.bachs.apiKey.isConfigured
                              ? `Leave blank to keep ${gatewaySettings.bachs.apiKey.masked}`
                              : 'sk_live_...'
                          }
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="bachs-webhook-secret"
                            className="text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary"
                          >
                            Bachs Webhook Secret
                          </label>
                          {gatewaySettings?.bachs.webhookSecret.isConfigured && (
                            <span className="text-[11px] font-mono text-admin-text-muted">
                              Saved: {gatewaySettings.bachs.webhookSecret.masked}
                            </span>
                          )}
                        </div>
                        <input
                          id="bachs-webhook-secret"
                          type="password"
                          value={bachsWebhookSecret}
                          onChange={(e) => setBachsWebhookSecret(e.target.value)}
                          placeholder={
                            gatewaySettings?.bachs.webhookSecret.isConfigured
                              ? `Leave blank to keep ${gatewaySettings.bachs.webhookSecret.masked}`
                              : 'whsec_...'
                          }
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                      </div>
                    </div>
                  )}

                  {gatewayFeedback && (
                    <div
                      role="status"
                      className={`flex items-center gap-2 px-3.5 py-2.5 rounded-control border text-xs ${
                        gatewayFeedback.kind === 'success'
                          ? 'bg-admin-accent-bg/40 border-admin-accent/40 text-admin-text'
                          : 'bg-admin-danger-bg border-admin-danger/30 text-admin-danger'
                      }`}
                    >
                      {gatewayFeedback.kind === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-admin-accent shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-admin-danger shrink-0" />
                      )}
                      <span>{gatewayFeedback.message}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={savingGateway}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                    >
                      {savingGateway && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save Gateway Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTestConnection()}
                      disabled={testingGateway}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-control bg-admin-control border border-admin-border-strong text-xs font-medium text-admin-text hover:border-admin-text/40 disabled:opacity-40 transition-colors"
                    >
                      {testingGateway && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Test Connection
                    </button>
                  </div>

                  <div className="p-4 rounded-control bg-admin-surface border border-admin-border space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-mono uppercase tracking-[0.04em] text-admin-text-secondary">
                        Tenant Webhook URL
                      </span>
                      <div className="flex items-center gap-2 min-w-0">
                        <code className="font-mono text-xs text-admin-text truncate">
                          {activeWebhookUrl}
                        </code>
                        <CopyInlineButton value={activeWebhookUrl} />
                      </div>
                    </div>
                    <ol className="text-xs text-admin-text-muted space-y-1 list-decimal list-inside">
                      {provider === 'PAYSTACK' ? (
                        <>
                          <li>Copy your tenant webhook URL above.</li>
                          <li>Open Paystack Dashboard → Settings → API Keys &amp; Webhooks.</li>
                          <li>Paste the URL into Webhook URL and save your keys here.</li>
                        </>
                      ) : (
                        <>
                          <li>Copy your tenant webhook URL above.</li>
                          <li>Open Bachs.io Dashboard → Developers → Webhooks.</li>
                          <li>Register the URL and paste your API key and webhook secret above.</li>
                        </>
                      )}
                    </ol>
                  </div>
                </>
              )}
            </form>
          )}

          {active === 'billing' && (
            <div className="space-y-6">
              {loadingBilling && !billingSummary ? (
                <div className="py-10 flex items-center gap-2 text-xs text-admin-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
                  <span>Loading subscription billing…</span>
                </div>
              ) : billingError && !billingSummary ? (
                <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                  {billingError}
                </div>
              ) : billingSummary ? (
                <>
                  {(billingSummary.status === 'SOFT_LOCKED' ||
                    billingSummary.status === 'SUSPENDED') && (
                    <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium">
                          Your subscription is soft-locked.
                        </p>
                        <p className="mt-0.5 opacity-90">
                          New captive-portal purchases and dashboard actions are paused until you renew. Active WiFi sessions and WireGuard tunnels remain untouched.
                        </p>
                      </div>
                    </div>
                  )}

                  {billingSummary.status === 'GRACE' && (
                    <div className="p-4 rounded-control bg-admin-warning-bg border border-admin-warning/30 text-xs text-admin-warning flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium">Grace period active</p>
                        <p className="mt-0.5 opacity-90">
                          Renew before {formatBillingDate(billingSummary.graceEndsAt)} to avoid Soft Lock.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="p-5 rounded-panel bg-admin-surface border border-admin-border space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                          Platform Subscription
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-display text-lg font-semibold text-admin-text">
                            ₦{billingSummary.priceNgn.toLocaleString()} / {billingSummary.periodDays} Days
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-badge border text-[11px] font-mono uppercase tracking-[0.04em] ${getStatusBadgeClass(
                              billingSummary.status
                            )}`}
                          >
                            {billingSummary.status}
                          </span>
                        </div>
                      </div>

                      {billingSummary.status !== 'EXEMPT' && (
                        <button
                          type="button"
                          onClick={() => void handleRenewSubscription()}
                          disabled={initiatingCheckout}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                        >
                          {initiatingCheckout && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Renew ₦8,000 / 30 Days
                        </button>
                      )}
                    </div>

                    {checkoutLink && (
                      <div className="p-3 rounded-control bg-admin-control border border-admin-border flex items-center justify-between gap-3 text-xs">
                        <span className="text-admin-text-secondary">
                          Platform Bachs.io checkout ready:
                        </span>
                        <a
                          href={checkoutLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-admin-accent hover:underline font-medium shrink-0"
                        >
                          Open Checkout
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}

                    {billingError && (
                      <div className="p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                        {billingError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-admin-border">
                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                          {billingSummary.subscriptionExpiresAt ? 'Subscription Expires' : 'Trial Ends'}
                        </div>
                        <div className="mt-1 text-sm font-medium text-admin-text">
                          {billingSummary.status === 'EXEMPT'
                            ? 'Exempt'
                            : formatBillingDate(
                                billingSummary.subscriptionExpiresAt ?? billingSummary.trialEndsAt
                              )}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                          Router Quota
                        </div>
                        <div className="mt-1 text-sm font-medium font-mono text-admin-text">
                          {billingSummary.routerCount} / {billingSummary.maxRouters}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                          Grace Deadline
                        </div>
                        <div className="mt-1 text-sm font-medium text-admin-text">
                          {formatBillingDate(billingSummary.graceEndsAt)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-panel bg-admin-surface border border-admin-border overflow-hidden">
                    <div className="px-4 py-3 border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary">
                      Subscription Payment History
                    </div>
                    {billingSummary.payments.length === 0 ? (
                      <div className="px-4 py-6 text-xs text-admin-text-muted">
                        No subscription payments recorded yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-admin-canvas text-[11px] font-mono uppercase text-admin-text-secondary border-b border-admin-border">
                            <tr>
                              <th className="px-4 py-2.5">Date</th>
                              <th className="px-4 py-2.5">Reference</th>
                              <th className="px-4 py-2.5">Amount</th>
                              <th className="px-4 py-2.5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-admin-border">
                            {billingSummary.payments.map((p) => (
                              <tr key={p.id}>
                                <td className="px-4 py-2.5 text-admin-text-secondary">
                                  {formatBillingDate(p.paidAt ?? p.createdAt)}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-admin-text">
                                  {p.providerReference || p.id.slice(0, 8)}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-admin-text">
                                  ₦{p.amount.toLocaleString()}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-admin-text-secondary">
                                  {p.status}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              ) : null}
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
