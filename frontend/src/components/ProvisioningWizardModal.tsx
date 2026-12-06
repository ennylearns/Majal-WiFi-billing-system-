import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react'
import PortalQrCard from './PortalQrCard'
import RouterFormFields from './RouterFormFields'
import RouterReadinessChecklist from './RouterReadinessChecklist'
import { buildCaptivePortalUrl } from '../modules/router-fleet'
import type {
  ProvisioningCopyTarget,
  ProvisioningWizardState,
  ProvisioningWizardStep,
  RouterFormValues,
  WizardCheckInState,
} from '../modules/router-fleet'

interface ProvisioningWizardModalProps {
  wizard: ProvisioningWizardState
  formValues: RouterFormValues
  showAdvancedSettings: boolean
  submitting: boolean
  onClose: () => void
  onFieldChange: (field: keyof RouterFormValues, value: string) => void
  onToggleAdvanced: () => void
  onSubmitIdentify: (e: React.FormEvent) => void
  onRetry: () => void
  onCopy: (target: ProvisioningCopyTarget) => void
  onContinue: () => void
  onRetryInterfaces: () => void
  onTogglePort: (portName: string) => void
  onToggleAntiShare: (enabled: boolean) => void
  onFinishSetup: () => void
  onRerunReadiness: () => void
  onAddAnother: () => void
  onGoToRouter: () => void
  portalUrl?: string
  portalCopied?: boolean
  onCopyPortalUrl?: (url: string) => void
}

const WIZARD_STEPS: Array<{ key: ProvisioningWizardStep; number: number; label: string }> = [
  { key: 'identify', number: 1, label: 'Identify' },
  { key: 'provision', number: 2, label: 'Provision' },
  { key: 'configure', number: 3, label: 'Configure' },
  { key: 'done', number: 4, label: 'Done' },
]

const CheckInStatusRow: React.FC<{ checkIn: WizardCheckInState }> = ({ checkIn }) => {
  if (checkIn.status === 'connected') {
    return (
      <div className="flex items-center gap-2.5 pb-4 border-b border-admin-border">
        <CheckCircle2 className="w-4 h-4 text-admin-accent shrink-0" />
        <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
          <span className="text-xs font-medium text-admin-text">Connected</span>
          <span className="text-xs text-admin-text-muted truncate">
            {checkIn.message || 'WireGuard tunnel and RouterOS API verified'}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2.5 pb-4 border-b border-admin-border">
      <Loader2 className="w-3.5 h-3.5 animate-spin text-admin-accent shrink-0" />
      <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
        <span className="text-xs font-medium text-admin-text">
          {checkIn.status === 'checking'
            ? 'Checking router check-in…'
            : 'Waiting for router check-in…'}
        </span>
        {checkIn.message && (
          <span className="text-xs text-admin-text-muted truncate">{checkIn.message}</span>
        )}
      </div>
    </div>
  )
}

const ProvisioningWizardModal: React.FC<ProvisioningWizardModalProps> = ({
  wizard,
  formValues,
  showAdvancedSettings,
  submitting,
  onClose,
  onFieldChange,
  onToggleAdvanced,
  onSubmitIdentify,
  onRetry,
  onCopy,
  onContinue,
  onRetryInterfaces,
  onTogglePort,
  onToggleAntiShare,
  onFinishSetup,
  onRerunReadiness,
  onAddAnother,
  onGoToRouter,
  portalUrl,
  portalCopied = false,
  onCopyPortalUrl,
}) => {
  const {
    open,
    step,
    router,
    script,
    oneLiner,
    loading,
    error,
    submitError,
    copiedTarget,
    checkIn,
    configure,
    readiness,
  } = wizard
  const [fallbackExpanded, setFallbackExpanded] = useState(!oneLiner)

  useEffect(() => {
    setFallbackExpanded(!oneLiner)
  }, [router?.id, oneLiner])

  if (!open) return null

  const isReconfigure = wizard.mode === 'reconfigure'
  const activeIndex = WIZARD_STEPS.findIndex((item) => item.key === step)
  const copiedCommand = copiedTarget === 'command'
  const copiedScript = copiedTarget === 'script'
  const isConnected = checkIn.status === 'connected'
  const resolvedPortalUrl =
    portalUrl || router?.portalUrl || (router ? buildCaptivePortalUrl(router.id) : '')

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
    >
      <div className="bg-admin-surface rounded-[10px] w-full max-w-[600px] overflow-hidden border border-admin-border flex flex-col max-h-[90vh]">
        <div className="px-6 pt-5 pb-4 border-b border-admin-border bg-admin-canvas space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-admin-text truncate">
                {isReconfigure ? 'Reconfigure Router' : 'Provision Router'}
              </h2>
              <p className="text-xs text-admin-text-muted truncate mt-0.5">
                {router ? (
                  <>
                    <span className="text-admin-text-secondary">{router.name}</span>
                    {router.location && <span className="ml-1">· {router.location}</span>}
                  </>
                ) : (
                  'Connect a MikroTik RouterOS v7 gateway to Majal'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav aria-label="Provisioning steps" className="flex items-center gap-2 text-xs">
            {WIZARD_STEPS.map((item, idx) => {
              const isCurrent = item.key === step
              const isComplete = idx < activeIndex
              return (
                <React.Fragment key={item.key}>
                  <div
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`flex items-center gap-1.5 min-w-0 ${
                      isCurrent
                        ? 'text-admin-text font-medium'
                        : isComplete
                          ? 'text-admin-text-secondary'
                          : 'text-admin-text-muted'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full font-mono text-[10px] flex items-center justify-center shrink-0 ${
                        isCurrent
                          ? 'bg-admin-accent text-admin-accent-on font-semibold'
                          : isComplete
                            ? 'bg-admin-accent-bg text-admin-accent'
                            : 'bg-admin-control text-admin-text-muted'
                      }`}
                    >
                      {isComplete ? <Check className="w-2.5 h-2.5" /> : item.number}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </div>
                  {idx < WIZARD_STEPS.length - 1 && (
                    <span className="h-px flex-1 bg-admin-border" aria-hidden="true" />
                  )}
                </React.Fragment>
              )
            })}
          </nav>
        </div>

        {step === 'identify' && (
          <form onSubmit={onSubmitIdentify} className="flex flex-col flex-1 min-h-0">
            <div className="px-6 py-5 overflow-y-auto admin-scrollbar space-y-4">
              {submitError && (
                <div className="flex items-start gap-2.5 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <RouterFormFields
                idPrefix="wizard-router"
                formValues={formValues}
                showAdvancedSettings={showAdvancedSettings}
                onFieldChange={onFieldChange}
                onToggleAdvanced={onToggleAdvanced}
              />
            </div>

            <div className="px-6 py-3.5 border-t border-admin-border bg-admin-canvas flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create &amp; Continue
              </button>
            </div>
          </form>
        )}

        {step === 'provision' && (
          <>
            <div className="px-6 py-5 overflow-y-auto admin-scrollbar space-y-5 flex-1">
              <CheckInStatusRow checkIn={checkIn} />

              {loading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-admin-text-muted">
                  <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
                  <span className="text-xs font-mono uppercase tracking-[0.05em]">
                    Loading provisioning script…
                  </span>
                </div>
              ) : error ? (
                <div className="py-8 px-5 flex flex-col items-center justify-center gap-3 text-center bg-admin-danger-bg rounded-control border border-admin-danger/30">
                  <AlertCircle className="w-5 h-5 text-admin-danger" />
                  <p className="text-sm font-medium text-admin-text">
                    Failed to load provisioning script
                  </p>
                  <p className="text-xs text-admin-danger max-w-md">{error}</p>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-admin-control border border-admin-border-strong text-admin-text text-xs font-medium rounded-control hover:border-admin-text/40 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {oneLiner && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-xs text-admin-text-secondary">
                          Open <span className="text-admin-text font-medium">Winbox → New Terminal</span>, paste this command, and press Enter:
                        </p>
                        <button
                          type="button"
                          onClick={() => onCopy('command')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity shrink-0"
                        >
                          {copiedCommand ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedCommand ? 'Copied!' : 'Copy Command'}
                        </button>
                      </div>

                      <div className="bg-admin-canvas rounded-control border border-admin-border overflow-hidden">
                        <pre className="p-3.5 text-xs font-mono text-admin-text overflow-x-auto admin-scrollbar leading-relaxed">
                          <code>{oneLiner}</code>
                        </pre>
                      </div>
                      <p className="text-[11px] text-admin-text-muted">
                        Link expires in 30 minutes · requires internet access on the router.
                      </p>
                    </div>
                  )}

                  <div className="border-t border-admin-border pt-3.5 space-y-3">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        {oneLiner ? (
                          <button
                            type="button"
                            onClick={() => setFallbackExpanded((prev) => !prev)}
                            aria-expanded={fallbackExpanded}
                            className="inline-flex items-center gap-1.5 text-xs text-admin-text-secondary hover:text-admin-text transition-colors"
                          >
                            {fallbackExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-admin-text-muted" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-admin-text-muted" />
                            )}
                            <span>Generated RouterOS v7 Script</span>
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-admin-text">
                            Generated RouterOS v7 Script
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onCopy('script')}
                          className="inline-flex items-center gap-1.5 text-xs text-admin-text-secondary hover:text-admin-text transition-colors"
                        >
                          {copiedScript ? (
                            <Check className="w-3.5 h-3.5 text-admin-accent" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedScript ? 'Copied!' : 'Copy Script'}
                        </button>
                      </div>

                      {fallbackExpanded && (
                        <div className="bg-admin-canvas rounded-control border border-admin-border overflow-hidden">
                          <pre className="p-3.5 text-xs font-mono text-admin-text-secondary overflow-x-auto overflow-y-auto admin-scrollbar max-h-60 leading-relaxed">
                            <code>{script}</code>
                          </pre>
                        </div>
                      )}
                    </div>

                    <details className="group">
                      <summary className="flex items-center gap-1.5 text-xs text-admin-text-muted hover:text-admin-text-secondary cursor-pointer list-none select-none transition-colors">
                        <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90 shrink-0" />
                        <span>RouterOS v7.17+ &ldquo;device-mode not allowed&rdquo;?</span>
                      </summary>
                      <p className="mt-2 pl-5 text-[11px] text-admin-text-secondary leading-relaxed">
                        Run{' '}
                        <code className="font-mono px-1.5 py-0.5 rounded bg-admin-canvas border border-admin-border text-admin-text">
                          /system device-mode update mode=advanced
                        </code>{' '}
                        and power cycle the router for 10 seconds before re-running the command.
                      </p>
                    </details>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-admin-border bg-admin-canvas flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!isConnected}
                onClick={onContinue}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
              >
                Continue
              </button>
            </div>
          </>
        )}

        {step === 'configure' && (
          <>
            <div className="px-6 py-5 overflow-y-auto admin-scrollbar space-y-4 flex-1">
              <div className="space-y-1">
                <h3 className="font-display text-sm font-semibold text-admin-text">
                  Configure Hotspot
                </h3>
                <p className="text-xs text-admin-text-secondary leading-relaxed">
                  Select user-facing interfaces to bridge into{' '}
                  <code className="font-mono text-admin-text">bridge-majal-hotspot</code>{' '}
                  (<code className="font-mono text-admin-text">10.5.50.0/24</code>).
                </p>
                <p className="flex items-center gap-1.5 text-[11px] text-admin-warning pt-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Overwrites prior bridge config on selected ports. Active WAN uplink is locked.
                  </span>
                </p>
              </div>

              {configure.submitError && (
                <div className="flex items-start gap-2.5 p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{configure.submitError}</span>
                </div>
              )}

              {configure.interfacesLoading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-admin-text-muted">
                  <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
                  <span className="text-xs font-mono uppercase tracking-[0.05em]">
                    Inspecting live router interfaces…
                  </span>
                </div>
              ) : configure.interfacesError ? (
                <div className="py-8 px-5 flex flex-col items-center justify-center gap-3 text-center bg-admin-danger-bg rounded-control border border-admin-danger/30">
                  <AlertCircle className="w-5 h-5 text-admin-danger" />
                  <p className="text-sm font-medium text-admin-text">
                    Failed to inspect router interfaces
                  </p>
                  <p className="text-xs text-admin-danger max-w-md">{configure.interfacesError}</p>
                  <button
                    type="button"
                    onClick={onRetryInterfaces}
                    className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-admin-control border border-admin-border-strong text-admin-text text-xs font-medium rounded-control hover:border-admin-text/40 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
              ) : configure.interfaces.length === 0 ? (
                <div className="py-8 px-5 flex flex-col items-center justify-center gap-2 text-center bg-admin-canvas rounded-control border border-admin-border">
                  <p className="text-xs font-medium text-admin-text">
                    No Ethernet or wireless interfaces found
                  </p>
                  <button
                    type="button"
                    onClick={onRetryInterfaces}
                    className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 bg-admin-control border border-admin-border text-admin-text text-xs font-medium rounded-control hover:border-admin-border-strong transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                      Router Interfaces
                    </span>
                    <button
                      type="button"
                      onClick={onRetryInterfaces}
                      className="inline-flex items-center gap-1 text-[11px] text-admin-text-muted hover:text-admin-text transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                  <div className="divide-y divide-admin-border rounded-control border border-admin-border bg-admin-canvas overflow-hidden">
                    {configure.interfaces.map((iface) => {
                      const selected = configure.selectedPorts.includes(iface.name)
                      return (
                        <label
                          key={iface.name}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors ${
                            iface.isWan
                              ? 'opacity-60 cursor-not-allowed'
                              : 'cursor-pointer hover:bg-admin-control/50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              aria-label={iface.name}
                              checked={selected}
                              disabled={iface.isWan || configure.submitting}
                              onChange={() => onTogglePort(iface.name)}
                              className="w-4 h-4 rounded border-admin-border-strong bg-admin-surface text-admin-accent focus:ring-admin-accent disabled:cursor-not-allowed"
                            />
                            <div className="min-w-0 flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-medium text-admin-text">
                                {iface.name}
                              </span>
                              <span className="text-[11px] font-mono text-admin-text-muted">
                                {iface.type}
                              </span>
                              {iface.currentBridge && (
                                <span className="text-[11px] font-mono text-admin-text-muted">
                                  · {iface.currentBridge}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            {iface.isWan && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.04em] text-admin-warning">
                                <Lock className="w-3 h-3" />
                                WAN
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-mono ${
                                iface.running ? 'text-admin-text-secondary' : 'text-admin-text-muted'
                              }`}
                            >
                              {iface.running ? 'Up' : 'Down'}
                            </span>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-4 pt-3.5 border-t border-admin-border">
                <div className="min-w-0">
                  <span id="anti-share-label" className="text-xs font-medium text-admin-text block">
                    Anti-Share
                  </span>
                  <span className="text-[11px] text-admin-text-muted leading-snug block mt-0.5">
                    Single-device login (shared-users=1) and TTL=1 tethering block.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="anti-share-label"
                  aria-checked={configure.antiShare}
                  disabled={configure.submitting}
                  onClick={() => onToggleAntiShare(!configure.antiShare)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
                    configure.antiShare
                      ? 'bg-admin-accent border-admin-accent'
                      : 'bg-admin-control border-admin-border-strong'
                  } disabled:opacity-40`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      configure.antiShare ? 'translate-x-4' : 'translate-x-0.5'
                    } mt-[1px]`}
                  />
                </button>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-admin-border bg-admin-canvas flex items-center justify-between gap-3">
              <div className="text-xs text-admin-text-muted hidden sm:block">
                {configure.selectedPorts.length === 0
                  ? 'Select at least one user-facing port to continue.'
                  : `${configure.selectedPorts.length} port${configure.selectedPorts.length === 1 ? '' : 's'} selected`}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={
                    configure.submitting ||
                    configure.interfacesLoading ||
                    configure.selectedPorts.length === 0
                  }
                  onClick={onFinishSetup}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                >
                  {configure.submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {configure.submitting ? 'Building Hotspot…' : 'Finish setup'}
                </button>
              </div>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <div className="px-6 py-5 overflow-y-auto admin-scrollbar flex-1 space-y-5">
              {readiness.status === 'checking' ? (
                <div className="flex items-center gap-2.5 pb-4 border-b border-admin-border">
                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-admin-text block">
                      Running Router Readiness checks…
                    </span>
                    <span className="text-[11px] text-admin-text-muted block truncate">
                      Verifying tunnel, API, Hotspot, redirect, and login.html on {router?.name}
                    </span>
                  </div>
                </div>
              ) : readiness.result?.ready ? (
                <div className="flex items-center gap-2.5 pb-4 border-b border-admin-border">
                  <CheckCircle2 className="w-4 h-4 text-admin-accent shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-admin-text">
                      Router Ready
                    </h3>
                    <p className="text-xs text-admin-text-muted truncate">
                      {readiness.result.message}
                      {readiness.result.boardModel && (
                        <span className="ml-1.5 font-mono">
                          (
                          {[readiness.result.boardModel, readiness.result.routerOsVersion]
                            .filter(Boolean)
                            .join(' · ')}
                          )
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 pb-4 border-b border-admin-border">
                  <AlertTriangle className="w-4 h-4 text-admin-warning shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-admin-text">
                      Router Readiness Incomplete
                    </h3>
                    <p className="text-xs text-admin-text-muted truncate">
                      {readiness.result?.message ||
                        readiness.error ||
                        'One or more readiness checks require attention'}
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                    Router Readiness Checks
                  </span>
                  <button
                    type="button"
                    disabled={readiness.status === 'checking'}
                    onClick={onRerunReadiness}
                    className="inline-flex items-center gap-1.5 text-xs text-admin-text-secondary hover:text-admin-text disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${readiness.status === 'checking' ? 'animate-spin' : ''}`}
                    />
                    Run again
                  </button>
                </div>

                {readiness.result?.checks ? (
                  <RouterReadinessChecklist checks={readiness.result.checks} />
                ) : readiness.status === 'checking' ? (
                  <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-admin-text-muted">
                    <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
                    <span className="text-xs font-mono uppercase tracking-[0.05em]">
                      Inspecting live router state…
                    </span>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                    {readiness.result?.message ||
                      readiness.error ||
                      'Readiness check did not return details'}
                  </div>
                )}
              </div>

              {resolvedPortalUrl && (
                <div className="pt-4 border-t border-admin-border">
                  <PortalQrCard
                    routerName={router?.name || 'Router'}
                    routerLocation={router?.location}
                    portalUrl={resolvedPortalUrl}
                    copied={portalCopied}
                    onCopy={onCopyPortalUrl}
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-admin-border bg-admin-canvas flex items-center justify-between gap-2">
              {!isReconfigure ? (
                <button
                  type="button"
                  onClick={onAddAnother}
                  className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  Add another
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={onGoToRouter}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
              >
                Go to router
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default ProvisioningWizardModal
