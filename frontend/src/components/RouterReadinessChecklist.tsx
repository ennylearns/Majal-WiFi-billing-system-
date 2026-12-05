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
        const StatusIcon = check.passed ? CheckCircle2 : XCircle
        const statusBadge = (
          <span
            className={`${
              compact ? 'px-1.5' : 'inline-flex items-center px-2'
            } py-0.5 rounded-badge border text-[10px] font-mono uppercase tracking-[0.04em] shrink-0 ${
              check.passed
                ? 'bg-admin-accent-bg border-admin-accent/40 text-admin-text'
                : 'bg-admin-danger-bg border-admin-danger/30 text-admin-danger'
            }`}
          >
            {check.passed ? 'Pass' : 'Fail'}
          </span>
        )
        const hardwareBadge = hardwareMeta ? (
          <span
            className={
              compact
                ? 'block text-[10px] font-mono text-admin-text-secondary truncate'
                : 'text-[10px] font-mono px-1.5 py-0.5 rounded-badge bg-admin-control border border-admin-border text-admin-text-secondary'
            }
          >
            {hardwareMeta}
          </span>
        ) : null

        return (
          <div
            key={key}
            className={
              compact
                ? 'p-2.5 rounded-control bg-admin-surface border border-admin-border space-y-1 min-w-0'
                : 'flex items-start justify-between gap-3 px-4 py-3 text-xs'
            }
          >
            <div className={compact ? 'space-y-1 min-w-0' : 'flex items-start gap-2.5 min-w-0'}>
              <div className={compact ? 'flex items-center justify-between gap-1.5' : 'contents'}>
                <div className={compact ? 'flex items-center gap-1.5 min-w-0' : 'contents'}>
                  <StatusIcon
                    className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4 mt-0.5'} ${
                      check.passed ? 'text-admin-accent' : 'text-admin-danger'
                    } shrink-0`}
                  />
                  {compact && (
                    <span className="text-[11px] font-medium text-admin-text truncate">
                      {label}
                    </span>
                  )}
                </div>
                {compact && statusBadge}
              </div>
              <div className={compact ? 'space-y-1 min-w-0' : 'min-w-0 space-y-0.5'}>
                {compact ? (
                  hardwareBadge
                ) : (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-admin-text">{label}</span>
                    {hardwareBadge}
                  </div>
                )}
                <p className="text-[11px] text-admin-text-muted leading-snug break-words">
                  {check.detail}
                </p>
              </div>
            </div>
            {!compact && statusBadge}
          </div>
        )
      })}
    </div>
  )
}

export default RouterReadinessChecklist
