import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { RefreshCw, Loader2, X } from 'lucide-react'
import { adminAPI } from '../services/api'
import { formatCurrency } from '../utils/formatters'
import toast from 'react-hot-toast'
import type { Payment } from '../types'

const STATUS_TABS = [
  { value: 'all', label: 'All' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const

const ELEVATED_CARD =
  'bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'

function customerLabel(payment: Payment): string {
  if (payment.user?.firstName && payment.user?.lastName) {
    return `${payment.user.firstName} ${payment.user.lastName}`
  }
  return payment.user?.phone || 'Guest Customer'
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-NG', {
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

function StatusDot({ status }: { status: Payment['status'] }) {
  const dotColor =
    status === 'COMPLETED'
      ? 'bg-emerald-400'
      : status === 'PENDING'
      ? 'bg-amber-400'
      : status === 'FAILED'
      ? 'bg-red-400'
      : 'bg-admin-text-muted'

  const label =
    status === 'COMPLETED'
      ? 'Completed'
      : status === 'PENDING'
      ? 'Pending'
      : status === 'FAILED'
      ? 'Failed'
      : 'Cancelled'

  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span className={status === 'COMPLETED' ? 'text-admin-text' : 'text-admin-text-secondary'}>
        {label}
      </span>
    </span>
  )
}

const PaymentsManagement: React.FC = () => {
  const [payments, setPayments] = useState<Payment[]>([])
  const [totals, setTotals] = useState({ revenue: 0, count: 0, pending: 0, failed: 0 })
  const [loading, setLoading] = useState(true)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null)

  const fetchPayments = useCallback(async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getPayments({
        page: currentPage,
        limit: 10,
        status: statusFilter === 'all' ? undefined : statusFilter,
      })

      if (response.success && response.data) {
        setPayments(response.data.payments || response.data.data || [])
        setTotalPages(response.data.pagination.pages)
        const totalsData = response.data.totals || response.totals
        if (totalsData) {
          setTotals(totalsData)
        }
      }
    } catch {
      toast.error('Failed to load payments')
    } finally {
      setLoading(false)
    }
  }, [currentPage, statusFilter])

  useEffect(() => {
    fetchPayments()
  }, [fetchPayments])

  const handleStatusFilterChange = (status: string) => {
    setStatusFilter(status)
    setCurrentPage(1)
    setSelectedPaymentId(null)
  }

  const selectedPayment = useMemo(
    () => payments.find((p) => p.id === selectedPaymentId) || null,
    [payments, selectedPaymentId]
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Payments
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Transaction history, revenue totals, and payment references.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchPayments}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-gradient-to-br from-[#14233F] via-[#181A19] to-[#181A19] border border-admin-accent/35 rounded-[10px] p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-admin-text-secondary">Total Revenue</div>
          <div className="font-display text-[32px] font-semibold text-admin-text tabular-nums tracking-[-0.025em] mt-3 leading-none">
            {formatCurrency(totals.revenue)}
          </div>
          <div className="text-xs text-admin-text-muted mt-3">
            Completed payments settled
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className={`${ELEVATED_CARD} p-5`}>
            <div className="text-xs font-medium text-admin-text-muted">Transactions</div>
            <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
              {totals.count.toLocaleString()}
            </div>
            <div className="text-xs text-admin-text-muted mt-2">All attempts</div>
          </div>

          <div className={`${ELEVATED_CARD} p-5`}>
            <div className="text-xs font-medium text-admin-text-muted">Pending</div>
            <div className="font-display text-[28px] font-semibold text-amber-400 tabular-nums tracking-[-0.02em] mt-2 leading-none">
              {totals.pending.toLocaleString()}
            </div>
            <div className="text-xs text-admin-text-muted mt-2">Awaiting confirmation</div>
          </div>

          <div className={`${ELEVATED_CARD} p-5`}>
            <div className="text-xs font-medium text-admin-text-muted">Failed</div>
            <div className="font-display text-[28px] font-semibold text-red-400 tabular-nums tracking-[-0.02em] mt-2 leading-none">
              {totals.failed.toLocaleString()}
            </div>
            <div className="text-xs text-admin-text-muted mt-2">Declined or errored</div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-5 border-b border-admin-border overflow-x-auto">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => handleStatusFilterChange(tab.value)}
            className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap ${
              statusFilter === tab.value
                ? 'border-admin-accent text-admin-text'
                : 'border-transparent text-admin-text-muted hover:text-admin-text'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted`}>
          <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
          <span className="text-xs font-mono uppercase tracking-[0.05em]">
            Loading payments…
          </span>
        </div>
      ) : payments.length === 0 ? (
        <div className={`${ELEVATED_CARD} p-12 text-center text-[13px] text-admin-text-muted`}>
          No payments match this filter.
        </div>
      ) : (
        <div className={`${ELEVATED_CARD} divide-y divide-admin-border/70 overflow-hidden`}>
          {payments.map((payment) => (
            <div
              key={payment.id}
              className="p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-admin-control/40 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[14px] font-medium text-admin-text">
                    {customerLabel(payment)}
                  </span>
                  <StatusDot status={payment.status} />
                  <span className="text-xs text-admin-text-muted">
                    · {payment.plan?.name || '—'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-admin-text-secondary">
                  <span className="font-mono text-admin-text-muted">
                    {payment.paymentReference || payment.id.slice(0, 10)}
                  </span>
                  <span className="uppercase">{payment.paymentMethod}</span>
                  <span>{formatTimestamp(payment.createdAt)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-admin-border/60">
                <div className="font-mono text-base font-semibold text-admin-text tabular-nums">
                  {formatCurrency(payment.amount)}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPaymentId(payment.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  Details
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-admin-text-muted pt-1">
          <span className="font-mono tabular-nums">
            Page {currentPage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {selectedPayment && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setSelectedPaymentId(null)} />
          <div className="relative z-10 w-full max-w-[420px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  Payment Details
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  {formatCurrency(selectedPayment.amount)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPaymentId(null)}
                aria-label="Close drawer"
                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              <div className="divide-y divide-admin-border/70 border-y border-admin-border/70 text-xs">
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Status</span>
                  <StatusDot status={selectedPayment.status} />
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Customer</span>
                  <span className="text-admin-text font-medium">
                    {customerLabel(selectedPayment)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Plan</span>
                  <span className="text-admin-text">
                    {selectedPayment.plan?.name || '—'}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Method</span>
                  <span className="font-mono text-admin-text uppercase">
                    {selectedPayment.paymentMethod}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-admin-text-muted shrink-0">Reference</span>
                  <span className="font-mono text-admin-text-secondary truncate">
                    {selectedPayment.paymentReference || '—'}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-admin-text-muted shrink-0">Payment ID</span>
                  <span className="font-mono text-admin-text-secondary truncate">
                    {selectedPayment.id}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-admin-text-muted shrink-0">Checkout Request ID</span>
                  <span className="font-mono text-admin-text-secondary truncate">
                    {selectedPayment.checkoutRequestId || '—'}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Created</span>
                  <span className="font-mono text-admin-text-secondary">
                    {formatTimestamp(selectedPayment.createdAt)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Last Updated</span>
                  <span className="font-mono text-admin-text-secondary">
                    {formatTimestamp(selectedPayment.updatedAt)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default PaymentsManagement
