import React, { useState, useEffect, useCallback } from 'react'
import {
  Power,
  RefreshCw,
  Loader2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { adminAPI } from '../services/api'
import { formatCurrency } from '../utils/formatters'
import toast from 'react-hot-toast'
import type { Session } from '../types'

const STATUS_TABS = [
  { value: 'all', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'TERMINATED', label: 'Terminated' },
] as const

function subscriberLabel(session: Session): string {
  if (session.user?.firstName && session.user?.lastName) {
    return `${session.user.firstName} ${session.user.lastName}`
  }
  return session.user?.phone || session.phone || 'Unknown Subscriber'
}

function formatElapsed(start: string, end?: string): string {
  const startTime = new Date(start).getTime()
  const endTime = end ? new Date(end).getTime() : Date.now()
  const diff = Math.max(0, endTime - startTime)
  const hours = Math.floor(diff / (1000 * 60 * 60))
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))
  return `${hours}h ${minutes}m`
}

function formatDataUsed(bytes?: number): string {
  if (!bytes) return '0.00 MB'
  const mb = Number(bytes) / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
  return `${mb.toFixed(2)} MB`
}

function formatTimestamp(iso?: string): string {
  if (!iso) return '—'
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

function SessionStatusBadge({ status }: { status: Session['status'] }) {
  const styles =
    status === 'ACTIVE'
      ? 'bg-admin-accent-bg text-admin-text border-admin-accent/30'
      : status === 'EXPIRED'
      ? 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
      : 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${styles}`}
    >
      {status}
    </span>
  )
}

const SessionsManagement: React.FC = () => {
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [statusFilter, setStatusFilter] = useState('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const fetchSessions = useCallback(async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getSessions({
        page: currentPage,
        limit: 10,
        status: statusFilter === 'all' ? undefined : statusFilter,
      })

      if (response.success && response.data) {
        setSessions(response.data.sessions || response.data.data || [])
        setTotalPages(response.data.pagination.pages)
      }
    } catch {
      toast.error('Failed to load sessions')
    } finally {
      setLoading(false)
    }
  }, [currentPage, statusFilter])

  useEffect(() => {
    fetchSessions()
  }, [fetchSessions])

  const handleStatusFilterChange = (status: string) => {
    setStatusFilter(status)
    setCurrentPage(1)
    setExpandedId(null)
  }

  const handleTerminateSession = async (sessionId: string) => {
    if (!confirm('Are you sure you want to terminate this session?')) return
    try {
      await adminAPI.terminateSession(sessionId)
      toast.success('Session terminated successfully')
      fetchSessions()
    } catch {
      toast.error('Failed to terminate session')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Sessions
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Monitor live hotspot connections, data consumption, and active MikroTik leases.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchSessions}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="space-y-4">
        <div className="flex items-center gap-1 p-1 rounded-control bg-admin-surface border border-admin-border w-fit">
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
                Loading sessions…
              </span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="p-12 text-center text-[13px] text-admin-text-muted">
              No sessions found for this status filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                    <th className="w-10 px-3" />
                    <th className="px-4 font-medium">Subscriber</th>
                    <th className="px-4 font-medium">IP / MAC</th>
                    <th className="px-4 font-medium">Plan</th>
                    <th className="px-4 font-medium">Elapsed</th>
                    <th className="px-4 font-medium">Data</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {sessions.map((session) => {
                    const isExpanded = expandedId === session.id
                    return (
                      <React.Fragment key={session.id}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : session.id)}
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
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="text-[13px] font-medium text-admin-text">
                              {subscriberLabel(session)}
                            </div>
                            {session.user?.phone && session.user?.firstName && (
                              <div className="font-mono text-[11px] text-admin-text-muted">
                                {session.user.phone}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                            <div>{session.ipAddress || '—'}</div>
                            {session.macAddress && (
                              <div className="text-[11px] text-admin-text-muted">
                                {session.macAddress}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="text-[13px] text-admin-text">
                              {session.plan?.name || (session.isTrial ? 'Free Trial' : '—')}
                            </div>
                            {session.plan?.price !== undefined && (
                              <div className="font-mono text-[11px] text-admin-text-muted tabular-nums">
                                {formatCurrency(session.plan.price)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary tabular-nums whitespace-nowrap">
                            {formatElapsed(session.startTime, session.endTime)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary tabular-nums whitespace-nowrap">
                            {formatDataUsed(session.dataUsed)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <SessionStatusBadge status={session.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {session.status === 'ACTIVE' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleTerminateSession(session.id)
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs font-medium text-admin-danger hover:border-admin-danger/60 transition-colors"
                              >
                                <Power className="w-3 h-3" />
                                Terminate
                              </button>
                            ) : (
                              <span className="text-xs text-admin-text-muted">—</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-admin-canvas/80">
                            <td colSpan={8} className="px-6 py-4 border-t border-admin-border">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Started
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 tabular-nums">
                                    {formatTimestamp(session.startTime)}
                                  </div>
                                </div>
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Ended
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 tabular-nums">
                                    {formatTimestamp(session.endTime)}
                                  </div>
                                </div>
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Session Token
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 truncate">
                                    {session.sessionToken}
                                  </div>
                                </div>
                                <div>
                                  <div className="font-mono text-[10px] uppercase tracking-[0.05em] text-admin-text-muted">
                                    Router Session ID
                                  </div>
                                  <div className="font-mono text-admin-text-secondary mt-1 truncate">
                                    {session.routerSessionId || '—'}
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

export default SessionsManagement
