import React from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import type { RouterReadinessChecks } from '../types'

interface RouterReadinessChecklistProps {
  checks: RouterReadinessChecks
  compact?: boolean
}

const READINESS_CHECK_ITEMS: Array<{
  key: keyof RouterReadinessChecks
  label: string
}> = [
  { key: 'tunnel', label: 'WireGuard Tunnel' },
  { key: 'api', label: 'RouterOS API' },
  { key: 'hotspot', label: 'Hotspot' },
  { key: 'redirect', label: 'Captive Portal Redirect' },
  { key: 'loginPage', label: 'Login Page' },
]

const RouterReadinessChecklist: React.FC<RouterReadinessChecklistProps> = ({
  checks,
  compact = false,
}) => {
  return (
    <div
      className={
        compact
          ? 'grid grid-cols-1 md:grid-cols-5 gap-2'
          : 'divide-y divide-admin-border rounded-control border border-admin-border bg-admin-canvas overflow-hidden'
      }
    >
      {READINESS_CHECK_ITEMS.map(({ key, label }) => {
        const check = checks[key]
        const hardwareMeta =
          key === 'api' && (checks.api.boardModel || checks.api.routerOsVersion)
            ? [checks.api.boardModel, checks.api.routerOsVersion].filter(Boolean).join(' · ')
            : null

        if (compact) {
          return (
            <div
              key={key}
              className="p-2.5 rounded-control bg-admin-surface border border-admin-border space-y-1 min-w-0"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {check.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-admin-danger shrink-0" />
                  )}
                  <span className="text-[11px] font-medium text-admin-text truncate">{label}</span>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded-badge border text-[10px] font-mono uppercase tracking-[0.04em] shrink-0 ${
                    check.passed
                      ? 'bg-admin-accent-bg border-admin-accent/40 text-admin-text'
                      : 'bg-admin-danger-bg border-admin-danger/30 text-admin-danger'
                  }`}
                >
                  {check.passed ? 'Pass' : 'Fail'}
                </span>
              </div>
              {hardwareMeta && (
                <div className="text-[10px] font-mono text-admin-text-secondary truncate">
                  {hardwareMeta}
                </div>
              )}
              <p className="text-[11px] text-admin-text-muted leading-snug break-words">
                {check.detail}
              </p>
            </div>
          )
        }

        return (
          <div key={key} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
            <div className="flex items-start gap-2.5 min-w-0">
              {check.passed ? (
                <CheckCircle2 className="w-4 h-4 text-admin-accent shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-admin-danger shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-admin-text">{label}</span>
                  {hardwareMeta && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-badge bg-admin-control border border-admin-border text-admin-text-secondary">
                      {hardwareMeta}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-admin-text-muted leading-snug break-words">
                  {check.detail}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[10px] font-mono uppercase tracking-[0.04em] shrink-0 ${
                check.passed
                  ? 'bg-admin-accent-bg border-admin-accent/40 text-admin-text'
                  : 'bg-admin-danger-bg border-admin-danger/30 text-admin-danger'
              }`}
            >
              {check.passed ? 'Pass' : 'Fail'}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export default RouterReadinessChecklist
