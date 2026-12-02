import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  Wallet,
  Banknote,
  RefreshCw,
  Database,
  ShieldCheck,
  Globe,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  UserCog,
  PlusSquare,
  Router as RouterIcon,
} from 'lucide-react'
import { formatCurrency } from '../utils/formatters'
import { adminAPI } from '../services/api'
import type { DashboardStats, Payment, HealthCheckResponse } from '../types'

interface DashboardOverviewProps {
  stats: DashboardStats | null
  statsError?: boolean
  onRefresh?: () => void
  refreshing?: boolean
}

type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral'

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  success: 'bg-admin-accent-bg text-admin-text border-admin-accent/30',
  warning: 'bg-admin-warning-bg text-admin-warning border-admin-warning/30',
  danger: 'bg-admin-danger-bg text-admin-danger border-admin-danger/30',
  neutral: 'bg-admin-control text-admin-text-secondary border-admin-border-strong',
}

function StatusBadge({ variant, label }: { variant: BadgeVariant; label: string }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${BADGE_CLASSES[variant]}`}
    >
      {label}
    </span>
  )
}

function paymentVariant(status: Payment['status']): BadgeVariant {
  if (status === 'COMPLETED') return 'success'
  if (status === 'PENDING') return 'warning'
  if (status === 'FAILED') return 'danger'
  return 'neutral'
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-KE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return iso
  }
}

const QUICK_ACTIONS = [
  {
    href: '/admin/users',
    icon: UserCog,
    label: 'Manage Customers',
    desc: 'Review user accounts, subscriptions, and MAC bindings.',
  },
  {
    href: '/admin/plans',
    icon: PlusSquare,
    label: 'Create New Plan',
    desc: 'Configure bandwidth limits, durations, and NGN tariffs.',
  },
  {
    href: '/admin/routers',
    icon: RouterIcon,
    label: 'MikroTik Fleet',
    desc: 'Deploy ROS scripts and monitor router link health.',
  },
] as const

const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  stats,
  statsError = false,
  onRefresh,
  refreshing = false,
}) => {
  const navigate = useNavigate()

  const [payments, setPayments] = useState<Payment[]>([])
  const [paymentsLoading, setPaymentsLoading] = useState(true)
  const [paymentsError, setPaymentsError] = useState(false)

  const [health, setHealth] = useState<HealthCheckResponse | null>(null)
  const [healthLoading, setHealthLoading] = useState(true)

  const fetchHealth = useCallback(() => {
    if (typeof adminAPI.getHealth !== 'function') {
      setHealthLoading(false)
      return
    }
    setHealthLoading(true)
    adminAPI
      .getHealth()
      .then(res => {
        setHealth(res)
      })
      .catch(() => {
        setHealth({
          postgres: { status: 'error', message: 'Failed to fetch status' },
          bachs: { status: 'error', message: 'Failed to fetch status' },
          wireguard: { status: 'error', message: 'Failed to fetch status' },
        })
      })
      .finally(() => setHealthLoading(false))
  }, [])

  const fetchPayments = useCallback(() => {
    setPaymentsLoading(true)
    setPaymentsError(false)
    adminAPI
      .getPayments({ limit: 5, page: 1 })
      .then(res => {
        if (res.success && res.data?.payments) setPayments(res.data.payments)
        else if (res.success && (res.data as any)?.data) {
          setPayments((res.data as any).data as Payment[])
        }
      })
      .catch(() => {
        setPaymentsError(true)
      })
      .finally(() => setPaymentsLoading(false))
  }, [])

  useEffect(() => {
    fetchHealth()
    fetchPayments()
  }, [fetchHealth, fetchPayments])

  const handleRefreshAll = () => {
    fetchHealth()
    fetchPayments()
    onRefresh?.()
  }

  if (!stats) {
    if (statsError) {
      return (
        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-8 flex flex-col items-center justify-center text-center gap-3">
          <p className="text-sm font-medium text-admin-text">
            Unable to load dashboard metrics
          </p>
          <p className="text-xs text-admin-text-muted">
            Check that the backend API is reachable and try again.
          </p>
          <button
            type="button"
            onClick={handleRefreshAll}
            className="mt-1 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-admin-control border border-admin-border-strong text-[13px] font-medium text-admin-text hover:bg-admin-canvas transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )
    }
    return (
      <div className="flex flex-col gap-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className="bg-admin-surface rounded-[10px] border border-admin-border p-5 animate-pulse"
            >
              <div className="h-3 bg-admin-control rounded w-1/2 mb-4" />
              <div className="h-7 bg-admin-control rounded w-2/3" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  const allOperational =
    !!health &&
    health.postgres.status === 'ok' &&
    health.bachs.status === 'ok' &&
    health.wireguard.status === 'ok'

  const infraRows: Array<{
    label: string
    detail: string
    status: string
    variant: BadgeVariant
    icon: React.ComponentType<{ className?: string }>
  }> = [
    {
      label: 'PostgreSQL Database',
      status: health?.postgres.status === 'ok' ? 'Online' : 'Error',
      detail:
        health?.postgres.message ||
        (health?.postgres.status === 'ok' ? 'Connected' : 'Unavailable'),
      variant: health?.postgres.status === 'ok' ? 'success' : 'danger',
      icon: Database,
    },
    {
      label: 'Bachs',
      status: health?.bachs.status === 'ok' ? 'Online' : 'Error',
      detail:
        health?.bachs.message ||
        (health?.bachs.status === 'ok' ? 'Configured' : 'Missing configuration'),
      variant: health?.bachs.status === 'ok' ? 'success' : 'danger',
      icon: ShieldCheck,
    },
    {
      label: 'WireGuard',
      status: health?.wireguard.status === 'ok' ? 'Online' : 'Error',
      detail:
        health?.wireguard.message ||
        (health?.wireguard.status === 'ok' ? 'Interface active' : 'Unavailable'),
      variant: health?.wireguard.status === 'ok' ? 'success' : 'danger',
      icon: Globe,
    },
  ]

  const isBusy = refreshing || healthLoading

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] leading-tight text-admin-text">
            Dashboard Overview
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Hotspot operations, RADIUS session accounting, and gateway throughput.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={isBusy}
          className="inline-flex items-center gap-2 self-start sm:self-auto px-3 py-1.5 rounded-lg bg-admin-control border border-admin-border-strong text-[13px] font-medium text-admin-text hover:bg-admin-surface transition-colors duration-150 disabled:opacity-50"
          aria-label="Refresh data"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-admin-text-secondary ${isBusy ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col min-h-[124px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-[0.06em] font-medium text-admin-text-secondary">
              Active Sessions
            </span>
            <span
              className={`w-2 h-2 rounded-full ${
                stats.activeSessions > 0 ? 'bg-admin-accent' : 'bg-admin-text-muted'
              }`}
            />
          </div>
          <div className="mt-4">
            <div className="text-[28px] font-semibold tabular-nums text-admin-text leading-none tracking-[-0.02em]">
              {stats.activeSessions.toLocaleString()}
            </div>
            <div className="flex items-center gap-1.5 mt-2.5 text-xs text-admin-text-muted">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  stats.activeSessions > 0 ? 'bg-admin-accent' : 'bg-admin-text-muted'
                }`}
              />
              <span>
                {stats.activeSessions > 0 ? 'Live across access points' : 'No active sessions'}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col min-h-[124px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-[0.06em] font-medium text-admin-text-secondary">
              Today&apos;s Revenue
            </span>
            <Banknote className="w-4 h-4 text-admin-text-muted" />
          </div>
          <div className="mt-4">
            <div className="text-[28px] font-semibold tabular-nums text-admin-text leading-none tracking-[-0.02em]">
              {formatCurrency(stats.todayRevenue)}
            </div>
            <div className="mt-2.5 text-xs text-admin-text-muted">Today</div>
          </div>
        </div>

        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col min-h-[124px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-[0.06em] font-medium text-admin-text-secondary">
              Total Revenue
            </span>
            <Wallet className="w-4 h-4 text-admin-text-muted" />
          </div>
          <div className="mt-4">
            <div className="text-[28px] font-semibold tabular-nums text-admin-text leading-none tracking-[-0.02em]">
              {formatCurrency(stats.totalRevenue)}
            </div>
          </div>
        </div>

        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col min-h-[124px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-[0.06em] font-medium text-admin-text-secondary">
              Total Users
            </span>
            <Users className="w-4 h-4 text-admin-text-muted" />
          </div>
          <div className="mt-4">
            <div className="text-[28px] font-semibold tabular-nums text-admin-text leading-none tracking-[-0.02em]">
              {stats.totalUsers.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold tracking-[-0.015em] text-admin-text">
              Infrastructure Status
            </h2>
            <button
              type="button"
              onClick={handleRefreshAll}
              className={`inline-flex items-center gap-1.5 text-xs font-medium hover:underline ${
                allOperational
                  ? 'text-admin-accent'
                  : health
                  ? 'text-admin-danger'
                  : 'text-admin-text-muted'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  allOperational
                    ? 'bg-admin-accent'
                    : health
                    ? 'bg-admin-danger'
                    : 'bg-admin-text-muted'
                }`}
              />
              {healthLoading && !health
                ? 'Checking Systems…'
                : allOperational
                ? 'All Systems Operational'
                : 'System Issues Detected'}
            </button>
          </div>

          <div className="bg-admin-surface rounded-[10px] border border-admin-border divide-y divide-admin-border">
            {healthLoading && !health ? (
              <div className="p-6 text-[13px] text-admin-text-muted text-center">
                Loading infrastructure status…
              </div>
            ) : (
              infraRows.map(svc => {
                const Icon = svc.icon
                return (
                  <div
                    key={svc.label}
                    className="px-5 py-4 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-admin-canvas border border-admin-border flex items-center justify-center text-admin-text-secondary shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-admin-text truncate">
                          {svc.label}
                        </div>
                        <div className="text-xs text-admin-text-muted truncate mt-0.5">
                          {svc.detail}
                        </div>
                      </div>
                    </div>
                    <StatusBadge variant={svc.variant} label={svc.status} />
                  </div>
                )
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold tracking-[-0.015em] text-admin-text">
              Quick Actions
            </h2>
          </div>

          <div className="bg-admin-surface rounded-[10px] border border-admin-border divide-y divide-admin-border">
            {QUICK_ACTIONS.map(action => {
              const Icon = action.icon
              return (
                <button
                  key={action.href}
                  type="button"
                  onClick={() => navigate(action.href)}
                  className="group w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-admin-control transition-colors duration-150 first:rounded-t-[10px] last:rounded-b-[10px]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-admin-canvas border border-admin-border flex items-center justify-center text-admin-text-secondary group-hover:text-admin-text group-hover:border-admin-border-strong transition-colors duration-150 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-admin-text">
                        {action.label}
                      </div>
                      <div className="text-xs text-admin-text-muted truncate mt-0.5">
                        {action.desc}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-admin-text-muted group-hover:text-admin-text group-hover:translate-x-0.5 transition-all duration-150 shrink-0" />
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-[-0.015em] text-admin-text">
              Recent Transactions
            </h2>
            <p className="text-xs text-admin-text-muted mt-0.5">
              Real-time captive portal checkout events &amp; automated session provisioning.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/admin/payments')}
            className="inline-flex items-center gap-1 self-start sm:self-auto text-xs font-medium text-admin-text-secondary hover:text-admin-text transition-colors"
          >
            <span>View All</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-admin-surface rounded-[10px] border border-admin-border overflow-hidden">
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-admin-canvas/60 border-b border-admin-border">
                  {(
                    [
                      'Identifier / Phone',
                      'Plan',
                      'Reference',
                      'Amount (NGN)',
                      'Timestamp',
                      'Status',
                    ] as const
                  ).map((col, ci) => (
                    <th
                      key={col}
                      className={`h-10 px-5 text-[11px] font-mono uppercase tracking-[0.06em] font-medium text-admin-text-secondary whitespace-nowrap ${
                        ci === 3 || ci === 5 ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border">
                {paymentsLoading && (
                  <tr>
                    <td colSpan={6} className="h-14 px-5 text-[13px] text-admin-text-muted text-center">
                      Loading…
                    </td>
                  </tr>
                )}
                {!paymentsLoading && paymentsError && (
                  <tr>
                    <td colSpan={6} className="h-16 px-5 text-[13px] text-admin-danger text-center">
                      <div className="inline-flex items-center gap-3">
                        <span>Failed to load recent transactions.</span>
                        <button
                          type="button"
                          onClick={fetchPayments}
                          className="px-2.5 py-1 rounded-md bg-admin-control border border-admin-border-strong text-xs text-admin-text hover:bg-admin-canvas"
                        >
                          Retry
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
                {!paymentsLoading && !paymentsError && payments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="h-14 px-5 text-[13px] text-admin-text-muted text-center">
                      No recent transactions.
                    </td>
                  </tr>
                )}
                {!paymentsLoading &&
                  !paymentsError &&
                  payments.map(p => {
                    const identifier = p.user?.phone || p.user?.email || '—'
                    const plan = p.plan?.name || '—'
                    const ref = p.paymentReference || p.checkoutRequestId || '—'
                    const amount = formatCurrency(p.amount)
                    const ts = formatTimestamp(p.createdAt)
                    const variant = paymentVariant(p.status)
                    const label = p.status.charAt(0) + p.status.slice(1).toLowerCase()

                    return (
                      <tr
                        key={p.id}
                        className="hover:bg-admin-control/60 transition-colors duration-150"
                      >
                        <td className="h-12 px-5 text-[13px] text-admin-text whitespace-nowrap tabular-nums">
                          {identifier}
                        </td>
                        <td className="h-12 px-5 text-[13px] text-admin-text whitespace-nowrap">
                          {plan}
                        </td>
                        <td className="h-12 px-5 text-xs font-mono text-admin-text-muted whitespace-nowrap">
                          {ref}
                        </td>
                        <td className="h-12 px-5 text-[13px] font-medium text-admin-text whitespace-nowrap text-right tabular-nums">
                          {amount}
                        </td>
                        <td className="h-12 px-5 text-xs text-admin-text-muted whitespace-nowrap tabular-nums">
                          {ts}
                        </td>
                        <td className="h-12 px-5 whitespace-nowrap text-right">
                          <StatusBadge variant={variant} label={label} />
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-admin-border flex items-center justify-between text-xs text-admin-text-muted">
            <span>
              Showing {payments.length} recent transaction{payments.length !== 1 ? 's' : ''}
            </span>
            <button
              type="button"
              onClick={() => navigate('/admin/payments')}
              className="inline-flex items-center gap-1 text-admin-text-secondary hover:text-admin-text font-medium transition-colors"
            >
              <span>View all payments</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default DashboardOverview
