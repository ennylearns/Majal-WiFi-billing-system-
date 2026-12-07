import React, { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import type { AdminEndpoints } from '../modules/http'
import type { PaymentGatewaySettings, PaymentProvider } from '../types'
import CopyInlineButton from './CopyInlineButton'

export interface SettingsGatewayTabProps {
  endpoints: Pick<
    AdminEndpoints,
    | 'getPaymentGatewaySettings'
    | 'updatePaymentGatewaySettings'
    | 'testPaymentGatewayConnection'
  >
}

const SettingsGatewayTab: React.FC<SettingsGatewayTabProps> = ({ endpoints }) => {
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
    if (hasLoadedGatewayRef.current) {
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
  }, [endpoints])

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
    <form onSubmit={(e) => void handleSaveGateway(e)} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-admin-text">Payment Gateway</h2>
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
  )
}

export default SettingsGatewayTab
