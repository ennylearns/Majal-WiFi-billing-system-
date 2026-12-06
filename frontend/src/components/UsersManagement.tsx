import React, { useState, useEffect, useCallback } from 'react'
import {
  ChevronRight,
  Laptop,
  Loader2,
  PowerOff,
  Radio,
  RefreshCw,
  Search,
  UserCheck,
  UserX,
  X,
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

function SessionStatusBadge({ status }: { status: Session['status'] }) {
  const styles =
    status === 'ACTIVE'
      ? 'bg-admin-accent-bg text-admin-text border-admin-accent/35'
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

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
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

  const handleSelectUser = async (userId: string) => {
    if (selectedUserId === userId) {
      setSelectedUserId(null)
      return
    }
    setSelectedUserId(userId)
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
        if (selectedUserId === user.id) {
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

  const selectedUser = users.find((u) => u.id === selectedUserId) ?? null
  const activeCount = users.filter((u) => u.isActive).length
  const inactiveCount = users.length - activeCount

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Users
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Manage customer accounts, active sessions, and bound devices.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchUsers()}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-surface border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5 text-admin-text-secondary" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          <div className="text-xs text-admin-text-muted">Total on Page</div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {users.length}
          </div>
        </div>
        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          <div className="flex items-center gap-1.5 text-xs text-admin-text-muted">
            <span className="w-1.5 h-1.5 rounded-full bg-admin-accent" />
            <span>Active</span>
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {activeCount}
          </div>
        </div>
        <div className="bg-admin-surface rounded-[10px] border border-admin-border p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          <div className="flex items-center gap-1.5 text-xs text-admin-text-muted">
            <span className="w-1.5 h-1.5 rounded-full bg-admin-danger" />
            <span>Inactive</span>
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {inactiveCount}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-admin-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search name, phone, or email…"
              className="w-full h-9 pl-9 pr-3 rounded-control bg-admin-surface border border-admin-border text-xs text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
            />
          </div>
          <div className="flex items-center gap-4 text-xs self-start sm:self-auto">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`capitalize pb-1 border-b-2 transition-colors ${
                  statusFilter === tab
                    ? 'border-admin-accent text-admin-text font-medium'
                    : 'border-transparent text-admin-text-muted hover:text-admin-text'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-admin-surface rounded-[10px] border border-admin-border overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          {loading ? (
            <div className="p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted">
              <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
              <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading users…</span>
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="p-12 text-center text-xs text-admin-text-muted">
              No users found for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted h-10">
                    <th className="px-5 font-medium">Customer</th>
                    <th className="px-4 font-medium">Phone</th>
                    <th className="px-4 font-medium">Email</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="px-5 font-medium text-right">Joined</th>
                    <th className="w-8 pr-4" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {visibleUsers.map((user) => {
                    const isSelected = selectedUserId === user.id
                    return (
                      <tr
                        key={user.id}
                        onClick={() => void handleSelectUser(user.id)}
                        className={`group h-12 cursor-pointer transition-colors ${
                          isSelected ? 'bg-admin-accent-bg/35' : 'hover:bg-admin-control/50'
                        }`}
                      >
                        <td className="px-5 text-[13px] font-medium text-admin-text whitespace-nowrap">
                          {userDisplayName(user)}
                        </td>
                        <td className="px-4 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                          {user.phone}
                        </td>
                        <td className="px-4 text-xs text-admin-text-muted whitespace-nowrap">
                          {user.email || '—'}
                        </td>
                        <td className="px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs text-admin-text-secondary">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                user.isActive ? 'bg-admin-accent' : 'bg-admin-danger'
                              }`}
                            />
                            {user.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="px-5 text-right font-mono text-xs text-admin-text-muted tabular-nums whitespace-nowrap">
                          {formatDate(user.createdAt)}
                        </td>
                        <td className="pr-4 text-right text-admin-text-muted">
                          <ChevronRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity inline" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-admin-border flex items-center justify-between text-xs text-admin-text-muted">
              <span className="font-mono tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {selectedUser && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setSelectedUserId(null)} />
          <div className="relative z-10 w-full max-w-[420px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border bg-admin-canvas flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-admin-text">
                  {userDisplayName(selectedUser)}
                </h2>
                <p className="text-xs font-mono text-admin-text-muted mt-0.5">
                  {selectedUser.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                aria-label="Close"
                className="p-1 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleActive(selectedUser)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  {selectedUser.isActive ? (
                    <>
                      <UserX className="w-3.5 h-3.5 text-admin-danger" />
                      <span>Deactivate Account</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3.5 h-3.5 text-admin-accent" />
                      <span>Activate Account</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTerminateActiveSessions(selectedUser)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-warning-bg border border-admin-warning/30 text-xs font-medium text-admin-warning hover:border-admin-warning/60 transition-colors"
                >
                  <PowerOff className="w-3.5 h-3.5" />
                  <span>Terminate Active Sessions</span>
                </button>
              </div>

              {loadingExpand ? (
                <div className="py-6 flex items-center gap-2 text-xs text-admin-text-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
                  <span>Loading details…</span>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                      <Radio className="w-3.5 h-3.5" />
                      <span>Recent Sessions ({expandedSessions.length})</span>
                    </div>
                    {expandedSessions.length === 0 ? (
                      <p className="text-xs text-admin-text-muted">No sessions found.</p>
                    ) : (
                      <div className="border-t border-admin-border divide-y divide-admin-border">
                        {expandedSessions.slice(0, 5).map((s) => (
                          <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                            <span className="text-admin-text truncate">
                              {s.plan?.name || 'Standard Plan'}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-[11px] text-admin-text-muted tabular-nums">
                                {formatDateTime(s.startTime)}
                              </span>
                              <SessionStatusBadge status={s.status} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                      <Laptop className="w-3.5 h-3.5" />
                      <span>Bound MAC Addresses ({expandedMacs.length})</span>
                    </div>
                    {expandedMacs.length === 0 ? (
                      <p className="text-xs text-admin-text-muted">No MAC addresses bound.</p>
                    ) : (
                      <div className="border-t border-admin-border divide-y divide-admin-border">
                        {expandedMacs.map((m, idx) => (
                          <div key={idx} className="py-2.5 flex items-center justify-between text-xs font-mono">
                            <span className="text-admin-text">{m.macAddress}</span>
                            <span className="text-[11px] text-admin-text-muted tabular-nums">
                              {m.lastSeen ? formatDateTime(m.lastSeen) : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default UsersManagement
