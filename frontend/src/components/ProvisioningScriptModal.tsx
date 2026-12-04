import React, { useState, useEffect } from 'react'
import {
  X,
  Copy,
  Check,
  Terminal,
  Loader2,
  AlertCircle,
  RefreshCw,
  Zap,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import type {
  ProvisioningCopyTarget,
  ProvisioningState,
} from '../modules/router-fleet'

interface ProvisioningScriptModalProps {
  provisioning: ProvisioningState
  onClose: () => void
  onRetry: () => void
  onCopy: (target: ProvisioningCopyTarget) => void
}

const ProvisioningScriptModal: React.FC<ProvisioningScriptModalProps> = ({
  provisioning,
  onClose,
  onRetry,
  onCopy,
}) => {
  const { router, script, oneLiner, loading, error, copiedTarget } = provisioning
  const [fallbackExpanded, setFallbackExpanded] = useState(!oneLiner)

  useEffect(() => {
    setFallbackExpanded(!oneLiner)
  }, [router?.id, oneLiner])

  if (!router) return null

  const copiedCommand = copiedTarget === 'command'
  const copiedScript = copiedTarget === 'script'

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
    >
      <div className="bg-admin-surface rounded-[10px] w-full max-w-2xl overflow-hidden border border-admin-border flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-admin-border bg-admin-canvas">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-control bg-admin-control border border-admin-border-strong flex items-center justify-center text-admin-text shrink-0">
              <Terminal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-admin-text truncate">
                Router Provisioning Script
              </h2>
              <p className="text-xs text-admin-text-muted truncate">
                Setup config for <span className="text-admin-text-secondary font-medium">{router.name}</span>
                {router.location && <span className="ml-1">({router.location})</span>}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-5 overflow-y-auto space-y-5">
          <div className="border-y border-admin-border py-3.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-3">
              Winbox Setup Steps
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-badge bg-admin-accent-bg border border-admin-accent/40 text-admin-text font-mono font-semibold flex items-center justify-center shrink-0 text-[11px]">
                  1
                </span>
                <div>
                  <span className="font-medium text-admin-text block">Connect</span>
                  <span className="text-admin-text-muted leading-snug">
                    Open Winbox and connect to your MikroTik router.
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-badge bg-admin-accent-bg border border-admin-accent/40 text-admin-text font-mono font-semibold flex items-center justify-center shrink-0 text-[11px]">
                  2
                </span>
                <div>
                  <span className="font-medium text-admin-text block">New Terminal</span>
                  <span className="text-admin-text-muted leading-snug">
                    Open New Terminal from the left navigation menu.
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-badge bg-admin-accent-bg border border-admin-accent/40 text-admin-text font-mono font-semibold flex items-center justify-center shrink-0 text-[11px]">
                  3
                </span>
                <div>
                  <span className="font-medium text-admin-text block">Paste & Run</span>
                  <span className="text-admin-text-muted leading-snug">
                    Paste the command or script below and press Enter.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-3 text-admin-text-muted bg-admin-canvas rounded-control border border-admin-border">
              <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
              <span className="text-xs font-mono uppercase tracking-[0.05em]">
                Loading provisioning script…
              </span>
            </div>
          ) : error ? (
            <div className="py-10 px-6 flex flex-col items-center justify-center gap-3 text-center bg-admin-danger-bg rounded-control border border-admin-danger/30">
              <AlertCircle className="w-6 h-6 text-admin-danger" />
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
            <div className="space-y-5">
              {oneLiner && (
                <div className="space-y-2.5 p-4 rounded-control bg-admin-canvas border border-admin-accent/40">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Zap className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                      <span className="text-xs font-medium text-admin-text">
                        Quick Setup (1-Line Command)
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-[0.04em] px-2 py-0.5 rounded-badge bg-admin-accent-bg border border-admin-accent/30 text-admin-text">
                        Recommended
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCopy('command')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity shrink-0"
                    >
                      {copiedCommand ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCommand ? 'Copied!' : 'Copy Command'}
                    </button>
                  </div>

                  <div className="bg-black/50 rounded-control border border-admin-border overflow-hidden">
                    <pre className="p-3.5 text-xs font-mono text-admin-text overflow-x-auto leading-relaxed">
                      <code>{oneLiner}</code>
                    </pre>
                  </div>
                  <p className="text-[11px] text-admin-text-muted">
                    This link expires in 30 minutes and requires internet access on the MikroTik router.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  {oneLiner ? (
                    <button
                      type="button"
                      onClick={() => setFallbackExpanded((prev) => !prev)}
                      aria-expanded={fallbackExpanded}
                      className="flex items-center gap-2 flex-wrap text-left hover:opacity-90 transition-opacity"
                    >
                      {fallbackExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-admin-text-muted" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-admin-text-muted" />
                      )}
                      <span className="text-xs font-medium text-admin-text">
                        Generated RouterOS v7 Script
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-[0.04em] px-2 py-0.5 rounded-badge bg-admin-accent-bg border border-admin-accent/30 text-admin-text">
                        Idempotent
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-[0.04em] px-2 py-0.5 rounded-badge bg-admin-control border border-admin-border-strong text-admin-text-secondary">
                        Fallback
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium text-admin-text">
                        Generated RouterOS v7 Script
                      </span>
                      <span className="text-[10px] font-mono uppercase tracking-[0.04em] px-2 py-0.5 rounded-badge bg-admin-accent-bg border border-admin-accent/30 text-admin-text">
                        Idempotent
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onCopy('script')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5 text-admin-accent" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedScript ? 'Copied!' : 'Copy Script'}
                  </button>
                </div>

                {fallbackExpanded && (
                  <>
                    <div className="bg-admin-canvas rounded-control border border-admin-border overflow-hidden">
                      <pre className="p-4 text-xs font-mono text-admin-text-secondary overflow-x-auto overflow-y-auto max-h-72 leading-relaxed">
                        <code>{script}</code>
                      </pre>
                    </div>
                    <p className="text-[11px] text-admin-text-muted">
                      Configures WireGuard tunnel, restricted API user, walled garden domains, and captive portal redirect.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-admin-border bg-admin-canvas flex items-center justify-between gap-3">
          <div className="text-xs text-admin-text-muted hidden sm:block">
            Paste directly into Winbox Terminal.
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!script || loading}
              onClick={() => onCopy('script')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
            >
              {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedScript ? 'Copied to Clipboard' : 'Copy to Clipboard'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ProvisioningScriptModal
