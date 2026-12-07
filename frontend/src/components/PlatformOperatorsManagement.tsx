import React, { useCallback, useEffect, useState } from 'react'
import { Building2, CalendarPlus, Loader2, RefreshCw, ShieldAlert, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import toast from 'react-hot-toast'
import { getErrorMessage } from '../modules/http'
import { adminEndpoints } from '../runtime'
import type { PlatformOperator, SubscriptionStatus } from '../types'
import { formatCurrency } from '../utils/formatters'

function formatExpiryDate(operator: PlatformOperator): string {
  if (operator.billingExempt && operator.subscriptionStatus === 'EXEMPT') {
    return 'Exempt'
  }
  const iso = operator.expiryDate ?? operator.subscriptionExpiresAt ?? operator.trialEndsAt
  if (!iso) {
    return '—'
  }
  try {
    return new Date(iso).toLocaleDateString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return iso
  }
}

function StatusBadge({ status }: { status: SubscriptionStatus }) {
  const styles =
    status === 'ACTIVE' || status === 'EXEMPT'
      ? 'bg-admin-accent-bg text-admin-text border-admin-accent/35'
      : status === 'TRIAL' || status === 'GRACE'
      ? 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
      : 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[10px] font-mono font-medium tracking-[0.04em] ${styles}`}
    >
      {status}
    </span>
  )
}

const PlatformOperatorsManagement: React.FC = () => {
  const [operators, setOperators] = useState<PlatformOperator[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [grantDaysTargetId, setGrantDaysTargetId] = useState<string | null>(null)
  const [daysValue, setDaysValue] = useState('30')

  const [capTargetId, setCapTargetId] = useState<string | null>(null)
  const [capValue, setCapValue] = useState('5')

  const fetchOperators = useCallback(async () => {
    try {
      setLoading(true)
      setLoadError(null)
      const list = await adminEndpoints.getPlatformOperators()
      setOperators(list)
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Failed to load operators')
      setLoadError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchOperators()
  }, [fetchOperators])

  const replaceOperator = (updated: PlatformOperator) => {
    setOperators((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
  }

  const handleToggleExempt = async (operator: PlatformOperator) => {
    try {
      setBusyId(operator.id)
      const updated = await adminEndpoints.toggleOperatorBillingExempt(
        operator.id,
        !operator.billingExempt
      )
      replaceOperator(updated)
      toast.success(
        updated.billingExempt
          ? `${updated.name} marked billing exempt`
          : `${updated.name} billing exemption removed`
      )
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to update billing exemption'))
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenGrantDays = (operator: PlatformOperator) => {
    setCapTargetId(null)
    setGrantDaysTargetId(operator.id)
    setDaysValue('30')
  }

  const handleApplyGrantDays = async (operator: PlatformOperator) => {
    const parsedDays = Number.parseInt(daysValue, 10)
    if (!Number.isInteger(parsedDays) || parsedDays < 1) {
      toast.error('Enter a valid positive number of days')
      return
    }
    try {
      setBusyId(operator.id)
      const updated = await adminEndpoints.grantOperatorSubscriptionDays(operator.id, parsedDays)
      replaceOperator(updated)
      setGrantDaysTargetId(null)
      toast.success(`Granted ${parsedDays} days to ${updated.name}`)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to grant subscription days'))
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenEditCap = (operator: PlatformOperator) => {
    setGrantDaysTargetId(null)
    setCapTargetId(operator.id)
    setCapValue(String(operator.maxRouters))
  }

  const handleSaveCap = async (operator: PlatformOperator) => {
    const parsedCap = Number.parseInt(capValue, 10)
    if (!Number.isInteger(parsedCap) || parsedCap < 1) {
      toast.error('Enter a valid router cap (minimum 1)')
      return
    }
    try {
      setBusyId(operator.id)
      const updated = await adminEndpoints.updateOperatorMaxRouters(operator.id, parsedCap)
      replaceOperator(updated)
      setCapTargetId(null)
      toast.success(`Updated router cap for ${updated.name} to ${parsedCap}`)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to update router cap'))
    } finally {
      setBusyId(null)
    }
  }

  const handleSuspendToggle = async (operator: PlatformOperator) => {
    const isSuspended = operator.subscriptionStatus === 'SUSPENDED'
    try {
      setBusyId(operator.id)
      const updated = isSuspended
        ? await adminEndpoints.unsuspendOperator(operator.id)
        : await adminEndpoints.suspendOperator(operator.id)
      replaceOperator(updated)
      toast.success(
        isSuspended ? `${updated.name} unsuspended` : `${updated.name} suspended`
      )
    } catch (error: unknown) {
      toast.error(
        getErrorMessage(error, isSuspended ? 'Failed to unsuspend operator' : 'Failed to suspend operator')
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Platform Operators
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Manage tenant subscriptions, billing exemptions, router quotas, and account status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchOperators()}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="bg-admin-surface border border-admin-border rounded-[10px] overflow-hidden">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
            <span className="text-xs font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              Loading operators…
            </span>
          </div>
        ) : loadError ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-admin-danger">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchOperators()}
              className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong"
            >
              Retry
            </button>
          </div>
        ) : operators.length === 0 ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center gap-2 text-center">
            <Building2 className="w-6 h-6 text-admin-text-muted" />
            <p className="text-sm font-medium text-admin-text">No operators registered</p>
            <p className="text-xs text-admin-text-muted">
              Operators will appear here once they sign up on the platform.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary">
                  <th className="py-3 px-4 font-medium">Operator</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Expiry</th>
                  <th className="py-3 px-4 font-medium">Routers / Cap</th>
                  <th className="py-3 px-4 font-medium">Settled Volume</th>
                  <th className="py-3 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border text-[13px]">
                {operators.map((op) => {
                  const isBusy = busyId === op.id
                  const isSuspended = op.subscriptionStatus === 'SUSPENDED'
                  return (
                    <tr key={op.id} className="hover:bg-admin-control/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-admin-text">{op.name}</div>
                        <div className="text-[11px] font-mono text-admin-text-muted mt-0.5">
                          /p/{op.slug}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={op.subscriptionStatus} />
                      </td>
                      <td className="py-3.5 px-4 text-admin-text-secondary tabular-nums">
                        {formatExpiryDate(op)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-admin-text tabular-nums">
                            {op.routerCount} / {op.maxRouters}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenEditCap(op)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-control bg-admin-control border border-admin-border text-[11px] text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong disabled:opacity-50"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Edit Cap
                          </button>
                        </div>
                        {capTargetId === op.id && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              aria-label="Max routers"
                              type="number"
                              min={1}
                              max={1000}
                              value={capValue}
                              onChange={(e) => setCapValue(e.target.value)}
                              className="w-20 px-2 py-1 rounded-control bg-admin-canvas border border-admin-border text-xs text-admin-text tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveCap(op)}
                              className="px-2 py-1 rounded-control bg-admin-accent text-admin-accent-on text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                            >
                              Save Cap
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-admin-text tabular-nums">
                        {formatCurrency(op.totalPaymentVolume)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleExempt(op)}
                            className="px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong disabled:opacity-50"
                          >
                            {op.billingExempt ? 'Remove Exempt' : 'Make Exempt'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenGrantDays(op)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong disabled:opacity-50"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            Grant Days
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSuspendToggle(op)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control border text-xs font-medium disabled:opacity-50 ${
                              isSuspended
                                ? 'bg-admin-accent text-admin-accent-on border-admin-accent hover:opacity-90'
                                : 'bg-admin-danger-bg text-admin-danger border-admin-danger/30 hover:border-admin-danger/60'
                            }`}
                          >
                            {isSuspended ? (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Unsuspend
                              </>
                            ) : (
                              <>
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Suspend
                              </>
                            )}
                          </button>
                        </div>

                        {grantDaysTargetId === op.id && (
                          <div className="mt-2 flex items-center justify-end gap-1.5">
                            <input
                              aria-label="Subscription days"
                              type="number"
                              min={1}
                              max={3650}
                              value={daysValue}
                              onChange={(e) => setDaysValue(e.target.value)}
                              className="w-20 px-2 py-1 rounded-control bg-admin-canvas border border-admin-border text-xs text-admin-text tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApplyGrantDays(op)}
                              className="px-2.5 py-1 rounded-control bg-admin-accent text-admin-accent-on text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                            >
                              Apply Days
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default PlatformOperatorsManagement
