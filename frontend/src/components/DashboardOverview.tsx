import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Activity,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  Database,
  Globe,
  PlusSquare,
  RefreshCw,
  Router as RouterIcon,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react'
import { formatCurrency } from '../utils/formatters'
import { getErrorMessage } from '../modules/http'
import { adminEndpoints } from '../runtime'
import type { DashboardStats, Payment, HealthCheckResponse } from '../types'

interface DashboardOverviewProps {
  stats: DashboardStats | null
  statsError?: boolean
  onRefresh?: () => void
  refreshing?: boolean
}

type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral'

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  success: 'bg-admin-accent-bg text-admin-text border-admin-accent/35',
  warning: 'bg-admin-warning-bg text-admin-warning border-admin-warning/30',
  danger: 'bg-admin-danger-bg text-admin-danger border-admin-danger/30',
  neutral: 'bg-admin-control text-admin-text-secondary border-admin-border-strong',
}

function StatusBadge({ variant, label }: { variant: BadgeVariant; label: string }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${BADGE_CLASSES[variant]}`}
    >
      {label}
    </span>
  )
}

function PaymentStatusDot({ status }: { status: Payment['status'] }) {
  const dotColor =
    status === 'COMPLETED'
      ? 'bg-emerald-400'
      : status === 'PENDING'
      ? 'bg-amber-400'
      : status === 'FAILED'
      ? 'bg-red-400'
      : 'bg-admin-text-muted'
  const label = status.charAt(0) + status.slice(1).toLowerCase()

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-admin-text-secondary">
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span>{label}</span>
    </span>
  )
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
    desc: 'Accounts, plans, and devices',
  },
  {
    href: '/admin/plans',
    icon: PlusSquare,
    label: 'Create New Plan',
    desc: 'Speeds, durations, and pricing',
  },
  {
    href: '/admin/routers',
    icon: RouterIcon,
    label: 'Routers',
    desc: 'Set up and monitor routers',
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
    setHealthLoading(true)
    adminEndpoints
      .getHealth()
      .then((res) => {
        setHealth(res)
      })
      .catch((error: unknown) => {
        toast.error(getErrorMessage(error, 'Failed to fetch infrastructure status'))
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
    adminEndpoints
      .getPayments({ limit: 5, page: 1 })
      .then((res) => {
        setPayments(res.items)
      })
      .catch((error: unknown) => {
        toast.error(getErrorMessage(error, 'Failed to load recent transactions'))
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
        <div className="bg-admin-surface rounded-[10px] border border-admin-border py-10 flex flex-col items-center justify-center text-center gap-3">
          <p className="text-sm font-medium text-admin-text">Unable to load dashboard metrics</p>
          <p className="text-xs text-admin-text-muted">
            Check that the backend API is reachable and try again.
          </p>
          <button
            type="button"
            onClick={handleRefreshAll}
            className="mt-1 inline-flex items-center gap-2 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border-strong text-[13px] font-medium text-admin-text hover:bg-admin-canvas transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )
    }
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-admin-surface rounded-[10px] border border-admin-border p-6 animate-pulse space-y-4">
          <div className="h-3 bg-admin-control rounded w-1/3" />
          <div className="h-9 bg-admin-control rounded w-1/2" />
        </div>
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="bg-admin-surface rounded-[10px] border border-admin-border p-5 animate-pulse space-y-4"
            >
              <div className="h-3 bg-admin-control rounded w-1/2" />
              <div className="h-8 bg-admin-control rounded w-2/3" />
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.025em] leading-tight text-admin-text">
            Overview
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Live network activity, revenue, and system health.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-2 rounded-control bg-admin-surface border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors disabled:opacity-50"
          aria-label="Refresh data"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-admin-text-secondary ${isBusy ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-[10px] border border-admin-accent/35 bg-gradient-to-br from-[#14233F] via-[#181A19] to-[#181A19] p-6 flex flex-col justify-between gap-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-secondary">
              Today&apos;s Revenue
            </span>
            <div className="w-7 h-7 rounded-lg bg-admin-accent-bg/80 border border-admin-accent/40 flex items-center justify-center text-admin-accent">
              <Banknote className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <div className="text-[38px] font-semibold tabular-nums tracking-[-0.03em] text-admin-text leading-none">
              {formatCurrency(stats.todayRevenue)}
            </div>
            <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between text-xs">
              <span className="text-admin-text-muted">Total all-time revenue</span>
              <span className="font-mono font-medium tabular-nums text-admin-text">
                {formatCurrency(stats.totalRevenue)}
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-admin-text-secondary">Active Sessions</span>
              <div className="w-7 h-7 rounded-lg bg-admin-accent-bg/70 border border-admin-accent/30 flex items-center justify-center text-admin-accent">
                <Activity className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-4">
              <div className="text-[30px] font-semibold tabular-nums tracking-[-0.02em] text-admin-text leading-none">
                {stats.activeSessions.toLocaleString()}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-admin-text-muted mt-2">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    stats.activeSessions > 0 ? 'bg-admin-accent' : 'bg-admin-text-muted'
                  }`}
                />
                <span>{stats.activeSessions > 0 ? 'Live now' : 'No active sessions'}</span>
              </div>
            </div>
          </div>

          <div className="bg-admin-surface rounded-[10px] border border-admin-border p-5 flex flex-col justify-between shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-admin-text-secondary">Total Users</span>
              <div className="w-7 h-7 rounded-lg bg-admin-control border border-admin-border-strong flex items-center justify-center text-admin-text-secondary">
                <Users className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-4">
              <div className="text-[30px] font-semibold tabular-nums tracking-[-0.02em] text-admin-text leading-none">
                {stats.totalUsers.toLocaleString()}
              </div>
              <div className="text-xs text-admin-text-muted mt-2">Registered customers</div>
            </div>
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
          Quick Actions
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon
            return (
              <button
                key={action.href}
                type="button"
                onClick={() => navigate(action.href)}
                className="group bg-admin-surface rounded-[10px] border border-admin-border hover:border-admin-border-strong p-4 flex items-center justify-between gap-3 text-left transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-admin-control border border-admin-border group-hover:bg-admin-accent-bg group-hover:border-admin-accent/40 group-hover:text-admin-accent flex items-center justify-center text-admin-text-secondary transition-colors shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-admin-text">{action.label}</div>
                    <div className="text-xs text-admin-text-muted truncate">{action.desc}</div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-admin-text-muted group-hover:text-admin-text group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            )
          })}
        </div>
      </section>

      <div className="bg-admin-surface rounded-[10px] border border-admin-border overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="px-5 py-3.5 border-b border-admin-border flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-admin-text">
            Recent Transactions
          </h2>
          <button
            type="button"
            onClick={() => navigate('/admin/payments')}
            className="inline-flex items-center gap-1 text-xs text-admin-text-secondary hover:text-admin-text transition-colors"
          >
            <span>View all</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="divide-y divide-admin-border/70">
          {paymentsLoading && (
            <div className="py-10 px-5 text-xs text-admin-text-muted text-center">
              Loading…
            </div>
          )}
          {!paymentsLoading && paymentsError && (
            <div className="py-10 px-5 text-xs text-admin-danger text-center">
              <div className="inline-flex items-center gap-3">
                <span>Failed to load recent transactions.</span>
                <button
                  type="button"
                  onClick={fetchPayments}
                  className="px-2.5 py-1 rounded-control bg-admin-control border border-admin-border-strong text-xs text-admin-text"
                >
                  Retry
                </button>
              </div>
            </div>
          )}
          {!paymentsLoading && !paymentsError && payments.length === 0 && (
            <div className="py-10 px-5 text-xs text-admin-text-muted text-center">
              No recent transactions yet.
            </div>
          )}
          {!paymentsLoading &&
            !paymentsError &&
            payments.map((p) => {
              const identifier =
                p.user?.firstName && p.user?.lastName
                  ? `${p.user.firstName} ${p.user.lastName}`
                  : p.user?.phone || p.user?.email || 'Guest'
              const plan = p.plan?.name || '—'
              const ref = p.paymentReference || p.checkoutRequestId
              const amount = formatCurrency(p.amount)
              const ts = formatTimestamp(p.createdAt)

              return (
                <div
                  key={p.id}
                  onClick={() => navigate('/admin/payments')}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-admin-control/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-[13px] font-medium text-admin-text truncate">
                        {identifier}
                      </span>
                      <PaymentStatusDot status={p.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-admin-text-muted">
                      <span>{plan}</span>
                      <span>{ts}</span>
                      {ref && <span className="font-mono">{ref}</span>}
                    </div>
                  </div>
                  <div className="font-mono text-[13px] font-medium text-admin-text tabular-nums shrink-0">
                    {amount}
                  </div>
                </div>
              )
            })}
        </div>
      </div>

      <div className="bg-admin-surface rounded-[10px] border border-admin-border overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="px-5 py-3.5 border-b border-admin-border flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-admin-text">
            Infrastructure Status
          </h2>
          <button
            type="button"
            onClick={handleRefreshAll}
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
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

        <div className="divide-y divide-admin-border">
          {healthLoading && !health ? (
            <div className="py-8 text-xs text-admin-text-muted text-center">
              Loading infrastructure status…
            </div>
          ) : (
            infraRows.map((svc) => {
              const Icon = svc.icon
              return (
                <div key={svc.label} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-admin-canvas border border-admin-border flex items-center justify-center text-admin-text-secondary shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-admin-text truncate">
                        {svc.label}
                      </div>
                      <div className="text-xs text-admin-text-muted truncate">{svc.detail}</div>
                    </div>
                  </div>
                  <StatusBadge variant={svc.variant} label={svc.status} />
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

export default DashboardOverview
