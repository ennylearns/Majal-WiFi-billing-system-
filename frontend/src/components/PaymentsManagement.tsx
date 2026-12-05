import React, { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Loader2, ChevronDown, ChevronRight } from 'lucide-react'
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

function customerLabel(payment: Payment): string {
  if (payment.user?.firstName && payment.user?.lastName) {
    return `${payment.user.firstName} ${payment.user.lastName}`
  }
  return payment.user?.phone || 'Unknown'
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

function PaymentStatusBadge({ status }: { status: Payment['status'] }) {
  const styles =
    status === 'COMPLETED'
      ? 'bg-admin-accent-bg text-admin-text border-admin-accent/30'
      : status === 'PENDING'
      ? 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
      : status === 'FAILED'
      ? 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'
      : 'bg-admin-control text-admin-text-muted border-admin-border-strong'

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${styles}`}
    >
      {status}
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
  const [expandedId, setExpandedId] = useState<string | null>(null)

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
    setExpandedId(null)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Payments
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Transaction ledger, settlement totals, and payment references.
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

      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-admin-border divide-y lg:divide-y-0 lg:divide-x divide-admin-border">
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Total Revenue
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {formatCurrency(totals.revenue)}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Transactions
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {totals.count.toLocaleString()}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Pending
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-warning mt-1">
            {totals.pending.toLocaleString()}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Failed
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-danger mt-1">
            {totals.failed.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex items-center gap-1 p-1 rounded-control bg-admin-surface border border-admin-border w-fit flex-wrap">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => handleStatusFilterChange(tab.value)}
              className={`px-3 py-1 rounded-badge text-xs font-mono uppercase tracking-[0.04em] transition-colors ${
                statusFilter === tab.value
                  ? 'bg-admin-control text-admin-text border border-admin-border-strong'
                  : 'text-admin-text-muted hover:text-admin-text border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="border-y border-admin-border">
          {loading ? (
            <div className="p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted">
              <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
              <span className="text-xs font-mono uppercase tracking-[0.05em]">
                Loading payments…
              </span>
            </div>
          ) : payments.length === 0 ? (
            <div className="p-12 text-center text-[13px] text-admin-text-muted">
              No payments match this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                    <th className="w-10 px-3" />
                    <th className="px-4 font-medium">Reference</th>
                    <th className="px-4 font-medium">Customer</th>
                    <th className="px-4 font-medium">Plan</th>
                    <th className="px-4 font-medium">Method</th>
                    <th className="px-4 font-medium text-right">Amount</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="px-4 font-medium text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {payments.map((payment) => {
                    const isExpanded = expandedId === payment.id
                    return (
                      <React.Fragment key={payment.id}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : payment.id)}
                          className={`h-12 cursor-pointer transition-colors ${
                            isExpanded ? 'bg-admin-control' : 'hover:bg-admin-control/50'
                          }`}
                        >
                          <td className="px-3 text-admin-text-muted">
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-admin-text" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                            {payment.paymentReference || payment.id.slice(0, 10)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="text-[13px] font-medium text-admin-text">
                              {customerLabel(payment)}
                            </div>
                            {payment.user?.phone && payment.user?.firstName && (
                              <div className="font-mono text-[11px] text-admin-text-muted">
                                {payment.user.phone}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-[13px] text-admin-text-secondary whitespace-nowrap">
                            {payment.plan?.name || '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-muted uppercase whitespace-nowrap">
                            {payment.paymentMethod}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-medium text-admin-text tabular-nums whitespace-nowrap">
                            {formatCurrency(payment.amount)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <PaymentStatusBadge status={payment.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-admin-text-muted tabular-nums whitespace-nowrap">
                            {formatTimestamp(payment.createdAt)}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-admin-canvas/80">
                            <td colSpan={8} className="px-6 py-4 border-t border-admin-border">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Payment ID
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 break-all">
                                    {payment.id}
                                  </div>
                                </div>
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Checkout Request ID
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 break-all">
                                    {payment.checkoutRequestId || '—'}
                                  </div>
                                </div>
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Last Updated
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 tabular-nums">
                                    {formatTimestamp(payment.updatedAt)}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-admin-border flex items-center justify-between text-xs text-admin-text-muted">
              <span className="font-mono tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default PaymentsManagement
