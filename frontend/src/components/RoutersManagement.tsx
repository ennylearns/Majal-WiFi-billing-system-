import React, { useCallback } from 'react'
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
  QrCode,
  Play,
  Settings,
} from 'lucide-react'
import toast from 'react-hot-toast'
import type { Router } from '../types'
import PortalQrCard from './PortalQrCard'
import ProvisioningWizardModal from './ProvisioningWizardModal'
import RouterFormFields from './RouterFormFields'
import RouterReadinessChecklist from './RouterReadinessChecklist'
import { useRouterFleet } from '../hooks/useRouterFleet'
import type {
  PortalCopySource,
  ProvisioningCopyTarget,
  RouterFleetRow,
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

  if (status === 'unconfigured') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border text-[11px] font-mono font-medium tracking-[0.04em] bg-admin-warning-bg text-admin-warning border-admin-warning/30"
        title={diagnosticMessage || 'Hotspot or Captive Portal setup incomplete'}
      >
        <AlertTriangle className="w-3 h-3" />
        Unconfigured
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
    highlightedRouterId,
    loading,
    refreshing,
    modalOpen,
    modalMode,
    formValues,
    showAdvancedSettings,
    submitting,
    wizard,
    portalQrRouter,
    portalCopiedSource,
    refreshRouters,
    openCreateModal,
    openEditModal,
    closeModal,
    setFormField,
    toggleAdvancedSettings,
    submitForm,
    deleteRouter,
    checkRouterReadiness,
    openProvisioning,
    resumeSetup,
    reconfigureRouter,
    closeProvisioning,
    retryProvisioning,
    copyProvisioning,
    continueWizard,
    loadWizardInterfaces,
    toggleHotspotPort,
    setWizardAntiShare,
    submitHotspotConfiguration,
    runWizardReadiness,
    addAnotherRouter,
    goToRouter,
    getPortalUrl,
    openPortalQr,
    closePortalQr,
    copyPortalUrl,
  } = useRouterFleet({ onLoadError: handleLoadError })

  const handleOpenCreate = () => {
    openCreateModal()
  }

  const handleOpenEdit = (router: Router) => {
    openEditModal(router)
  }

  const handleRefresh = async () => {
    const result = await refreshRouters()
    if (!result.ok) {
      toast.error('Failed to load routers')
    }
  }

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

  const handleResumeSetup = async (router: Router) => {
    const result = await resumeSetup(router)
    if (!result.ok) {
      toast.error(result.error)
    }
  }

  const handleReconfigure = async (router: Router) => {
    await reconfigureRouter(router)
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

  const handleFinishHotspotSetup = async () => {
    const result = await submitHotspotConfiguration()
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success('Hotspot configured on router')
  }

  const handleCopyPortalUrl = async (url: string, source: PortalCopySource) => {
    const result = await copyPortalUrl(url, source)
    if (!result.ok) {
      toast.error('Failed to copy to clipboard')
      return
    }
    toast.success('Captive Portal link copied to clipboard')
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
  const pendingCount = rows.filter(
    (r) => r.unifiedStatus === 'pending' || r.unifiedStatus === 'unconfigured'
  ).length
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
                  const isHighlighted = highlightedRouterId === router.id
                  const readinessChecks =
                    diagnostic.status !== 'idle' && diagnostic.status !== 'testing'
                      ? diagnostic.checks
                      : undefined
                  return (
                    <React.Fragment key={router.id}>
                      <tr
                        data-highlighted={isHighlighted ? 'true' : undefined}
                        className={`h-14 transition-colors ${
                          isHighlighted
                            ? 'bg-admin-accent-bg/30 hover:bg-admin-accent-bg/40'
                            : 'hover:bg-admin-control/50'
                        }`}
                      >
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
                            onClick={() => void checkRouterReadiness(router.id)}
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
                          <div className="inline-flex items-center gap-1.5">
                            {!router.configuredAt &&
                              (row.unifiedStatus === 'pending' ||
                                row.unifiedStatus === 'unconfigured') && (
                                <button
                                  type="button"
                                  onClick={() => void handleResumeSetup(router)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control bg-admin-accent-bg border border-admin-accent/40 text-xs font-medium text-admin-text hover:border-admin-accent transition-colors"
                                >
                                  <Play className="w-3 h-3" />
                                  Resume setup
                                </button>
                              )}
                            {Boolean(router.configuredAt) && (
                              <button
                                type="button"
                                onClick={() => void handleReconfigure(router)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
                              >
                                <Settings className="w-3 h-3" />
                                Reconfigure
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openPortalQr(router)}
                              title="Portal QR"
                              aria-label={`Portal QR for ${router.name}`}
                              className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                            >
                              <QrCode className="w-4 h-4" />
                            </button>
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
                      {readinessChecks && (
                        <tr className="bg-admin-canvas/60">
                          <td colSpan={6} className="px-4 py-3">
                            <RouterReadinessChecklist checks={readinessChecks} compact={true} />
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
      </div>

      {modalOpen && isEditMode && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={closeModal} />
          <div className="relative z-10 w-full max-w-[440px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  MikroTik Gateway
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  Edit Router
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
              <RouterFormFields
                idPrefix="router"
                formValues={formValues}
                showAdvancedSettings={showAdvancedSettings}
                isEditMode={true}
                onFieldChange={setFormField}
                onToggleAdvanced={toggleAdvancedSettings}
              />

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
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {portalQrRouter && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-admin-surface rounded-[10px] w-full max-w-lg overflow-hidden border border-admin-border flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border bg-admin-canvas flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-control bg-admin-control border border-admin-border-strong flex items-center justify-center text-admin-text shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-admin-text truncate">
                    Captive Portal QR
                  </h2>
                  <p className="text-xs text-admin-text-muted truncate">
                    {portalQrRouter.name}
                    {portalQrRouter.location && ` (${portalQrRouter.location})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePortalQr}
                aria-label="Close"
                className="p-1.5 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              <PortalQrCard
                routerName={portalQrRouter.name}
                routerLocation={portalQrRouter.location}
                portalUrl={getPortalUrl(portalQrRouter.id)}
                copied={portalCopiedSource === 'fleet'}
                onCopy={(url) => void handleCopyPortalUrl(url, 'fleet')}
              />
            </div>

            <div className="px-5 py-3.5 border-t border-admin-border bg-admin-canvas flex justify-end">
              <button
                type="button"
                onClick={closePortalQr}
                className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ProvisioningWizardModal
        wizard={wizard}
        formValues={formValues}
        showAdvancedSettings={showAdvancedSettings}
        submitting={submitting}
        portalUrl={wizard.router ? getPortalUrl(wizard.router.id) : ''}
        portalCopied={portalCopiedSource === 'wizard'}
        onCopyPortalUrl={(url) => void handleCopyPortalUrl(url, 'wizard')}
        onClose={closeProvisioning}
        onFieldChange={setFormField}
        onToggleAdvanced={toggleAdvancedSettings}
        onSubmitIdentify={(e) => void handleSubmit(e)}
        onRetry={() => void handleRetryProvisioning()}
        onCopy={(target) => void handleCopyProvisioning(target)}
        onContinue={() => void continueWizard()}
        onRetryInterfaces={() => void loadWizardInterfaces()}
        onTogglePort={toggleHotspotPort}
        onToggleAntiShare={setWizardAntiShare}
        onFinishSetup={() => void handleFinishHotspotSetup()}
        onRerunReadiness={() => void runWizardReadiness()}
        onAddAnother={addAnotherRouter}
        onGoToRouter={() => void goToRouter()}
      />
    </div>
  )
}

export default RoutersManagement
