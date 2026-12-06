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
  RouterReadinessState,
} from '../modules/router-fleet'

const ELEVATED_CARD =
  'bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'

function getReadinessMessage(diagnostic: RouterReadinessState): string | undefined {
  return diagnostic.status !== 'idle' && diagnostic.status !== 'testing'
    ? diagnostic.message
    : undefined
}

const RouterStatusBadge: React.FC<{ row: RouterFleetRow }> = ({ row }) => {
  const { router, unifiedStatus: status, diagnostic } = row
  const diagnosticMessage = getReadinessMessage(diagnostic)

  if (status === 'pending') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-amber-400"
        title={diagnosticMessage || 'Provisioning script not yet executed on MikroTik'}
      >
        <AlertTriangle className="w-3.5 h-3.5" />
        Pending Setup
      </span>
    )
  }

  if (status === 'unconfigured') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-amber-400"
        title={diagnosticMessage || 'Hotspot or Captive Portal setup incomplete'}
      >
        <AlertTriangle className="w-3.5 h-3.5" />
        Unconfigured
      </span>
    )
  }

  if (status === 'offline') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-admin-text-muted"
        title={
          diagnosticMessage ||
          (router.lastHandshakeAt
            ? `Last seen ${new Date(router.lastHandshakeAt).toLocaleString()}`
            : 'WireGuard tunnel offline')
        }
      >
        <WifiOff className="w-3.5 h-3.5" />
        Offline
      </span>
    )
  }

  if (status === 'auth_failed') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-red-400"
        title={diagnosticMessage || 'Authentication failed'}
      >
        <XCircle className="w-3.5 h-3.5" />
        Auth Error
      </span>
    )
  }

  if (status === 'unreachable') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-admin-text-muted"
        title={diagnosticMessage || 'Router unreachable'}
      >
        <WifiOff className="w-3.5 h-3.5" />
        Unreachable
      </span>
    )
  }

  if (status === 'inactive') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-red-400">
        <WifiOff className="w-3.5 h-3.5" />
        Inactive
      </span>
    )
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-emerald-400"
      title={diagnosticMessage || 'Router online'}
    >
      <Wifi className="w-3.5 h-3.5" />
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

  const handleRefresh = async () => {
    const result = await refreshRouters()
    if (!result.ok) toast.error('Failed to load routers')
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
    if (!result.ok) toast.error('Failed to load provisioning script')
  }

  const handleResumeSetup = async (router: Router) => {
    const result = await resumeSetup(router)
    if (!result.ok) toast.error(result.error)
  }

  const handleRetryProvisioning = async () => {
    const result = await retryProvisioning()
    if (!result.ok) toast.error('Failed to load provisioning script')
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
            Connect MikroTik routers, run setup scripts, and monitor health.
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            Add Router
          </button>
        </div>
      </div>

      {loading ? (
        <div className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted`}>
          <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
          <span className="text-xs font-mono uppercase tracking-[0.05em]">Loading routers…</span>
        </div>
      ) : rows.length === 0 ? (
        <div className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3 text-center`}>
          <p className="text-[13px] font-medium text-admin-text">No routers yet</p>
          <p className="text-xs text-admin-text-muted">
            Add your first router to generate its setup script.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Router
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-admin-text-muted">
            <span>
              <strong className="text-admin-text font-medium">{rows.length}</strong>{' '}
              {rows.length === 1 ? 'router' : 'routers'}
            </span>
            <span>
              <strong className="text-emerald-400 font-medium">{onlineCount}</strong> online
            </span>
            <span>
              <strong className="text-amber-400 font-medium">{pendingCount}</strong> pending
            </span>
            <span>
              <strong className="text-red-400 font-medium">{issueCount}</strong> offline
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rows.map((row) => {
              const { router, diagnostic } = row
              const diagnosticMessage = getReadinessMessage(diagnostic)
              const isHighlighted = highlightedRouterId === router.id
              const readinessChecks =
                diagnostic.status !== 'idle' && diagnostic.status !== 'testing'
                  ? diagnostic.checks
                  : undefined
              return (
                <article
                  key={router.id}
                  data-router-card={router.id}
                  data-highlighted={isHighlighted ? 'true' : undefined}
                  className={`${ELEVATED_CARD} p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isHighlighted ? 'border-admin-accent/60 bg-admin-accent-bg/20' : ''
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-display text-base font-semibold text-admin-text truncate">
                          {router.name}
                        </h2>
                        <p className="text-xs text-admin-text-muted mt-0.5">
                          {router.location}
                        </p>
                      </div>
                      <RouterStatusBadge row={row} />
                    </div>

                    {diagnosticMessage && (
                      <div className="text-xs text-admin-text-muted">{diagnosticMessage}</div>
                    )}

                    {readinessChecks && (
                      <div className="pt-2 border-t border-admin-border/70">
                        <RouterReadinessChecklist checks={readinessChecks} compact={true} />
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-admin-border/70 flex flex-wrap items-center justify-between gap-2">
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

                    <div className="inline-flex flex-wrap items-center gap-1.5">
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
                          onClick={() => void reconfigureRouter(router)}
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
                        onClick={() => openEditModal(router)}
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
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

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
          <div className="bg-admin-surface rounded-[10px] w-full max-w-sm overflow-hidden border border-admin-border flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-admin-text truncate">
                  Captive Portal QR
                </h2>
                <p className="text-xs text-admin-text-muted truncate mt-0.5">
                  {portalQrRouter.name}
                  {portalQrRouter.location && ` (${portalQrRouter.location})`}
                </p>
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
