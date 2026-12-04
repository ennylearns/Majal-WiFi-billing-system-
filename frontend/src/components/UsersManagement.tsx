import React, { useState, useEffect, useCallback } from 'react'
import {
  Search,
  PowerOff,
  UserCheck,
  UserX,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Loader2,
} from 'lucide-react'
import { adminAPI } from '../services/api'
import toast from 'react-hot-toast'
import type { User, Session, MacBinding } from '../types'

function userDisplayName(user: User): string {
  if (user.firstName && user.lastName) return `${user.firstName} ${user.lastName}`
  if (user.firstName) return user.firstName
  return 'Unnamed Customer'
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-KE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return iso
  }
}

function formatDateTime(iso: string): string {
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

function UserStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] ${
        isActive
          ? 'bg-admin-accent-bg text-admin-text border-admin-accent/30'
          : 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'
      }`}
    >
      {isActive ? 'ACTIVE' : 'INACTIVE'}
    </span>
  )
}

function SessionStatusBadge({ status }: { status: Session['status'] }) {
  const styles =
    status === 'ACTIVE'
      ? 'bg-admin-accent-bg text-admin-text border-admin-accent/30'
      : status === 'EXPIRED'
      ? 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
      : 'bg-admin-control text-admin-text-secondary border-admin-border-strong'

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border text-[10px] font-mono font-medium tracking-[0.04em] ${styles}`}
    >
      {status}
    </span>
  )
}

const UsersManagement: React.FC = () => {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)
  const [expandedSessions, setExpandedSessions] = useState<Session[]>([])
  const [expandedMacs, setExpandedMacs] = useState<MacBinding[]>([])
  const [loadingExpand, setLoadingExpand] = useState(false)

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getUsers({
        page: currentPage,
        limit: 10,
        search: searchTerm || undefined,
      })

      if (response.success && response.data) {
        setUsers(response.data.users || response.data.data || [])
        setTotalPages(response.data.pagination.pages)
      }
    } catch {
      toast.error('Failed to load users')
    } finally {
      setLoading(false)
    }
  }, [currentPage, searchTerm])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  const handleSearchChange = (value: string) => {
    setSearchTerm(value)
    setCurrentPage(1)
  }

  const toggleExpand = async (userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null)
      return
    }
    setExpandedUserId(userId)
    setLoadingExpand(true)
    setExpandedSessions([])
    setExpandedMacs([])

    try {
      const [sessionsRes, macsRes] = await Promise.all([
        adminAPI.getUserSessions(userId),
        adminAPI.getUserMacBindings(userId),
      ])

      if (sessionsRes.success && sessionsRes.data) {
        setExpandedSessions(sessionsRes.data)
      } else {
        toast.error(sessionsRes.error || 'Failed to load session history')
      }

      if (macsRes.success && macsRes.data) {
        setExpandedMacs(macsRes.data)
      } else {
        toast.error(macsRes.error || 'Failed to load MAC bindings')
      }
    } catch {
      toast.error('Failed to load user details')
    } finally {
      setLoadingExpand(false)
    }
  }

  const handleTerminateActiveSessions = async (user: User) => {
    try {
      const res = await adminAPI.terminateUserSessions(user.id)
      if (res.success) {
        const count = res.data?.terminatedCount ?? 0
        toast.success(res.data?.message || `${count} active session(s) terminated`)
        if (expandedUserId === user.id) {
          const sessionsRes = await adminAPI.getUserSessions(user.id)
          if (sessionsRes.success && sessionsRes.data) {
            setExpandedSessions(sessionsRes.data)
          }
        }
      } else {
        toast.error(res.error || 'Failed to terminate active sessions')
      }
    } catch {
      toast.error('Failed to terminate active sessions')
    }
  }

  const handleToggleActive = async (user: User) => {
    try {
      const res = await adminAPI.toggleUserActive(user.id)
      if (res.success) {
        const newActiveState = res.data?.isActive ?? !user.isActive
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, isActive: newActiveState } : u))
        )
        toast.success(
          res.data?.isActive !== undefined
            ? `User ${res.data.isActive ? 'activated' : 'deactivated'} successfully`
            : 'User status updated successfully'
        )
      } else {
        toast.error(res.error || 'Failed to update user status')
      }
    } catch {
      toast.error('Failed to update user status')
    }
  }

  const visibleUsers = users.filter((u) => {
    if (statusFilter === 'active') return u.isActive
    if (statusFilter === 'inactive') return !u.isActive
    return true
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Users
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Click any row to inspect session history, bound MAC addresses, and account controls.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchUsers}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-admin-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Filter by name, phone, or email..."
              className="w-full pl-9 pr-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-control bg-admin-surface border border-admin-border self-start sm:self-auto">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1 rounded-badge text-xs font-mono uppercase tracking-[0.04em] transition-colors ${
                  statusFilter === tab
                    ? 'bg-admin-control text-admin-text border border-admin-border-strong'
                    : 'text-admin-text-muted hover:text-admin-text border border-transparent'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="border-y border-admin-border">
          {loading ? (
            <div className="p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted">
              <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
              <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading users…</span>
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="p-12 text-center text-[13px] text-admin-text-muted">
              No users found for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                    <th className="w-10 px-3" />
                    <th className="px-4 font-medium">Customer</th>
                    <th className="px-4 font-medium">Phone</th>
                    <th className="px-4 font-medium">Email</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="px-4 font-medium text-right">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {visibleUsers.map((user) => {
                    const isExpanded = expandedUserId === user.id
                    return (
                      <React.Fragment key={user.id}>
                        <tr
                          onClick={() => toggleExpand(user.id)}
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
                          <td className="px-4 py-2.5 text-[13px] font-medium text-admin-text whitespace-nowrap">
                            {userDisplayName(user)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                            {user.phone}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-admin-text-muted whitespace-nowrap">
                            {user.email || '—'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <UserStatusBadge isActive={user.isActive} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-admin-text-muted tabular-nums whitespace-nowrap">
                            {formatDate(user.createdAt)}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-admin-canvas/80">
                            <td colSpan={6} className="px-6 py-5 border-t border-admin-border">
                              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-admin-border">
                                <div className="font-mono text-xs text-admin-text-muted">
                                  ID: <span className="text-admin-text-secondary">{user.id}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleToggleActive(user)
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong"
                                  >
                                    {user.isActive ? (
                                      <>
                                        <UserX className="w-3.5 h-3.5 text-admin-danger" />
                                        Deactivate Account
                                      </>
                                    ) : (
                                      <>
                                        <UserCheck className="w-3.5 h-3.5 text-admin-accent" />
                                        Activate Account
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleTerminateActiveSessions(user)
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-warning-bg border border-admin-warning/30 text-xs font-medium text-admin-warning hover:border-admin-warning/60"
                                  >
                                    <PowerOff className="w-3.5 h-3.5" />
                                    Terminate Active Sessions
                                  </button>
                                </div>
                              </div>

                              {loadingExpand ? (
                                <div className="py-6 flex items-center gap-2 text-xs text-admin-text-muted">
                                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
                                  Fetching sessions and MAC bindings…
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                  <div>
                                    <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-2">
                                      Recent Sessions ({expandedSessions.length})
                                    </div>
                                    {expandedSessions.length === 0 ? (
                                      <p className="text-xs text-admin-text-muted">No sessions found.</p>
                                    ) : (
                                      <div className="space-y-1.5">
                                        {expandedSessions.slice(0, 5).map((s) => (
                                          <div
                                            key={s.id}
                                            className="flex items-center justify-between px-3 py-2 rounded-control bg-admin-surface border border-admin-border text-xs"
                                          >
                                            <span className="text-admin-text">
                                              {s.plan?.name || 'Standard Plan'}
                                            </span>
                                            <div className="flex items-center gap-2">
                                              <span className="font-mono text-admin-text-muted tabular-nums">
                                                {formatDateTime(s.startTime)}
                                              </span>
                                              <SessionStatusBadge status={s.status} />
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  <div>
                                    <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-2">
                                      Bound MAC Addresses ({expandedMacs.length})
                                    </div>
                                    {expandedMacs.length === 0 ? (
                                      <p className="text-xs text-admin-text-muted">
                                        No MAC addresses bound.
                                      </p>
                                    ) : (
                                      <div className="space-y-1.5">
                                        {expandedMacs.map((m, idx) => (
                                          <div
                                            key={idx}
                                            className="flex items-center justify-between px-3 py-2 rounded-control bg-admin-surface border border-admin-border text-xs font-mono"
                                          >
                                            <span className="text-admin-text">{m.macAddress}</span>
                                            <span className="text-admin-text-muted tabular-nums">
                                              {m.lastSeen ? formatDateTime(m.lastSeen) : '—'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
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

export default UsersManagement
