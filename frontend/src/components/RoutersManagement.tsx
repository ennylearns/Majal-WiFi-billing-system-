import React, { useCallback, useState } from 'react'
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Wifi,
  WifiOff,
  RefreshCw,
  Terminal,
  AlertTriangle,
  XCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
} from 'lucide-react'
import toast from 'react-hot-toast'
import type { Router } from '../types'
import ProvisioningScriptModal from './ProvisioningScriptModal'
import { useRouterFleet } from '../hooks/useRouterFleet'
import type {
  ProvisioningCopyTarget,
  RouterFleetRow,
  RouterFormValues,
  TunnelDiagnosticState,
} from '../modules/router-fleet'

function getDiagnosticMessage(diagnostic: TunnelDiagnosticState): string | undefined {
  return diagnostic.status !== 'idle' && diagnostic.status !== 'testing'
    ? diagnostic.message
    : undefined
}

const RouterStatusBadge: React.FC<{ row: RouterFleetRow }> = ({ row }) => {
  const { router, unifiedStatus: status, diagnostic } = row
  const diagnosticMessage = getDiagnosticMessage(diagnostic)

  if (status === 'pending') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-warning-bg text-admin-warning border-admin-warning/30"
        title={diagnosticMessage || 'Provisioning script not yet executed on MikroTik'}
      >
        <AlertTriangle className="w-3 h-3" />
        Pending Setup
      </span>
    )
  }

  if (status === 'offline') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-control text-admin-text-muted border-admin-border-strong"
        title={
          diagnosticMessage ||
          (router.lastHandshakeAt
            ? `Last seen ${new Date(router.lastHandshakeAt).toLocaleString()}`
            : 'WireGuard tunnel offline')
        }
      >
        <WifiOff className="w-3 h-3" />
        Offline
      </span>
    )
  }

  if (status === 'auth_failed') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-danger-bg text-admin-danger border-admin-danger/30"
        title={diagnosticMessage || 'Authentication failed'}
      >
        <XCircle className="w-3 h-3" />
        Auth Error
      </span>
    )
  }

  if (status === 'unreachable') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-control text-admin-text-muted border-admin-border-strong"
        title={diagnosticMessage || 'Router unreachable'}
      >
        <WifiOff className="w-3 h-3" />
        Unreachable
      </span>
    )
  }

  if (status === 'inactive') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-danger-bg text-admin-danger border-admin-danger/30">
        <WifiOff className="w-3 h-3" />
        Inactive
      </span>
    )
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-accent-bg text-admin-text border-admin-accent/30"
      title={diagnosticMessage || 'Router online'}
    >
      <Wifi className="w-3 h-3" />
      Online
    </span>
  )
}

const RoutersManagement: React.FC = () => {
  const handleLoadError = useCallback(() => {
    toast.error('Failed to load routers')
  }, [])

  const {
    rows,
    loading,
    refreshing,
    modalOpen,
    modalMode,
    formValues,
    showAdvancedSettings,
    submitting,
    provisioning,
    refreshRouters,
    openCreateModal,
    openEditModal,
    closeModal,
    setFormField,
    toggleAdvancedSettings,
    submitForm,
    deleteRouter,
    testRouterConnection,
    openProvisioning,
    closeProvisioning,
    retryProvisioning,
    copyProvisioning,
  } = useRouterFleet({ onLoadError: handleLoadError })

  const [showPassword, setShowPassword] = useState(false)

  const handleOpenCreate = () => {
    setShowPassword(false)
    openCreateModal()
  }

  const handleOpenEdit = (router: Router) => {
    setShowPassword(false)
    openEditModal(router)
  }

  const handleRefresh = async () => {
    const result = await refreshRouters()
    if (!result.ok) {
      toast.error('Failed to load routers')
    }
  }

  const field = (key: keyof RouterFormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFormField(key, e.target.value)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const result = await submitForm()
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success(result.mode === 'edit' ? 'Router updated' : 'Router created')
  }

  const handleOpenProvisioning = async (router: Router) => {
    const result = await openProvisioning(router)
    if (!result.ok) {
      toast.error('Failed to load provisioning script')
    }
  }

  const handleRetryProvisioning = async () => {
    const result = await retryProvisioning()
    if (!result.ok) {
      toast.error('Failed to load provisioning script')
    }
  }

  const handleCopyProvisioning = async (target: ProvisioningCopyTarget) => {
    const result = await copyProvisioning(target)
    if (!result.ok) {
      toast.error('Failed to copy to clipboard')
      return
    }
    toast.success(
      target === 'command'
        ? 'Quick setup command copied to clipboard'
        : 'Provisioning script copied to clipboard'
    )
  }

  const handleDelete = async (router: Router) => {
    if (!confirm(`Delete router "${router.name}"? This action cannot be undone.`)) return
    const result = await deleteRouter(router.id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success(
      result.outcome === 'deactivated'
        ? 'Router deactivated (active sessions exist)'
        : 'Router deleted'
    )
  }

  const isEditMode = modalMode === 'edit'
  const onlineCount = rows.filter((r) => r.unifiedStatus === 'online').length
  const pendingCount = rows.filter((r) => r.unifiedStatus === 'pending').length
  const issueCount = rows.length - onlineCount - pendingCount

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Routers
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            MikroTik router fleet, WireGuard tunnel status, and RouterOS provisioning scripts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-label="Refresh"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            Add Router
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-admin-border divide-y lg:divide-y-0 lg:divide-x divide-admin-border">
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Fleet Size
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {rows.length}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Online
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-text mt-1">
            {onlineCount}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Pending Setup
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-warning mt-1">
            {pendingCount}
          </div>
        </div>
        <div className="py-4 px-4">
          <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Offline / Issues
          </div>
          <div className="text-2xl font-semibold tabular-nums text-admin-danger mt-1">
            {issueCount}
          </div>
        </div>
      </div>

      <div className="border-y border-admin-border">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted">
            <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
            <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading routers…</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-[13px] font-medium text-admin-text">No routers yet</p>
            <p className="text-xs text-admin-text-muted">
              Add your first router to generate its WireGuard provisioning script.
            </p>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Router
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                  <th className="px-4 font-medium">Router</th>
                  <th className="px-4 font-medium">Location</th>
                  <th className="px-4 font-medium">Host / Port</th>
                  <th className="px-4 font-medium">Status</th>
                  <th className="px-4 font-medium">Diagnostics</th>
                  <th className="px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border">
                {rows.map((row) => {
                  const { router, diagnostic } = row
                  const diagnosticMessage = getDiagnosticMessage(diagnostic)
                  return (
                    <tr key={router.id} className="h-14 hover:bg-admin-control/50 transition-colors">
                      <td className="px-4 py-2.5 text-[13px] font-medium text-admin-text whitespace-nowrap">
                        {router.name}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-admin-text-secondary whitespace-nowrap">
                        {router.location}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-admin-text-secondary whitespace-nowrap">
                        {router.host}:{router.port}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <RouterStatusBadge row={row} />
                          {diagnosticMessage && (
                            <span className="text-[11px] text-admin-text-muted">
                              {diagnosticMessage}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void testRouterConnection(router.id)}
                          disabled={diagnostic.status === 'testing'}
                          aria-label={`Test connection for ${router.name}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                        >
                          {diagnostic.status === 'testing' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Wifi className="w-3.5 h-3.5" />
                          )}
                          {diagnostic.status === 'testing' ? 'Testing…' : 'Test'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleOpenProvisioning(router)}
                            title="Setup Script"
                            aria-label={`Setup Script for ${router.name}`}
                            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                          >
                            <Terminal className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(router)}
                            title="Edit router"
                            aria-label="Edit router"
                            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(router)}
                            title="Delete router"
                            aria-label="Delete router"
                            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-danger hover:bg-admin-danger-bg transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={closeModal} />
          <div className="relative z-10 w-full max-w-[440px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  MikroTik Gateway
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  {isEditMode ? 'Edit Router' : 'Add Router'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close"
                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 overflow-y-auto flex-1 space-y-4">
              <div>
                <label
                  htmlFor="router-name-input"
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
                >
                  Router Name <span className="text-admin-danger">*</span>
                </label>
                <input
                  id="router-name-input"
                  type="text"
                  required
                  value={formValues.name}
                  onChange={field('name')}
                  placeholder="e.g. Main Office Router"
                  className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                />
              </div>

              <div>
                <label
                  htmlFor="router-location-input"
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
                >
                  Location <span className="text-admin-danger">*</span>
                </label>
                <input
                  id="router-location-input"
                  type="text"
                  required
                  value={formValues.location}
                  onChange={field('location')}
                  placeholder="e.g. Block A, Floor 2"
                  className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={toggleAdvancedSettings}
                  aria-expanded={showAdvancedSettings}
                  className="flex items-center gap-1.5 text-xs font-mono text-admin-text-secondary hover:text-admin-text transition-colors pt-1"
                >
                  {showAdvancedSettings ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  Advanced network settings
                </button>

                {showAdvancedSettings && (
                  <div className="mt-3 p-3.5 rounded-control bg-admin-canvas border border-admin-border space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <label
                          htmlFor="router-host-input"
                          className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                        >
                          Host / IP
                        </label>
                        <input
                          id="router-host-input"
                          type="text"
                          value={formValues.host}
                          onChange={field('host')}
                          placeholder="Auto-assigned WireGuard IP"
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="router-port-input"
                          className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                        >
                          Port
                        </label>
                        <input
                          id="router-port-input"
                          type="number"
                          min={1}
                          max={65535}
                          value={formValues.port}
                          onChange={field('port')}
                          className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text focus:outline-none focus:border-admin-accent"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="router-username-input"
                        className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                      >
                        Username
                      </label>
                      <input
                        id="router-username-input"
                        type="text"
                        autoComplete="username"
                        value={formValues.username}
                        onChange={field('username')}
                        placeholder="Auto-generated"
                        className="w-full h-9 px-3 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="router-password-input"
                        className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted mb-1"
                      >
                        Password
                        {isEditMode && (
                          <span className="normal-case font-sans text-admin-text-muted ml-1">
                            (leave blank to keep current)
                          </span>
                        )}
                      </label>
                      <div className="relative">
                        <input
                          id="router-password-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={formValues.password}
                          onChange={field('password')}
                          placeholder={isEditMode ? '••••••••' : 'Auto-generated'}
                          className="w-full h-9 px-3 pr-9 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-accent"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-admin-text-muted hover:text-admin-text"
                          tabIndex={-1}
                        >
                          {showPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-admin-border flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isEditMode ? 'Save Changes' : 'Add Router'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ProvisioningScriptModal
        provisioning={provisioning}
        onClose={closeProvisioning}
        onRetry={() => void handleRetryProvisioning()}
        onCopy={(target) => void handleCopyProvisioning(target)}
      />
    </div>
  )
}

export default RoutersManagement
