import React, { useCallback, useState } from 'react'
import {
  Plus,
  Edit,
  Trash2,
  X,
  Router as RouterIcon,
  MapPin,
  Server,
  CheckCircle2,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  Wifi,
  WifiOff,
  RefreshCw,
  Terminal,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { adminAPI } from '../services/api'
import toast from 'react-hot-toast'
import type { Router, RouterDiagnosticStatus } from '../types'
import ProvisioningScriptModal from './ProvisioningScriptModal'
import { useRouterFleet } from '../hooks/useRouterFleet'
import type { ProvisioningCopyTarget, RouterFormValues } from '../modules/router-fleet'

type TestResult = {
  status: 'idle' | 'testing' | RouterDiagnosticStatus
  message?: string
}

const StatusBadge: React.FC<{ router: Router }> = ({ router }) => {
  const status = router.provisioningStatus ?? (router.isActive ? 'online' : 'inactive')

  if (status === 'pending') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-amber-50 text-amber-700 border-amber-200"
        title="Provisioning script not yet executed on MikroTik"
      >
        <AlertTriangle className="w-3 h-3" />
        Pending Setup
      </span>
    )
  }

  if (status === 'offline') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-gray-100 text-gray-600 border-gray-300"
        title={
          router.lastHandshakeAt
            ? `Last seen ${new Date(router.lastHandshakeAt).toLocaleString()}`
            : 'WireGuard tunnel offline'
        }
      >
        <WifiOff className="w-3 h-3" />
        Offline
      </span>
    )
  }

  if (status === 'inactive') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-red-50 text-red-700 border-red-200">
        <WifiOff className="w-3 h-3" />
        Inactive
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200">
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
    routers,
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
    openProvisioning,
    closeProvisioning,
    retryProvisioning,
    copyProvisioning,
  } = useRouterFleet({ onLoadError: handleLoadError })

  const [showPassword, setShowPassword] = useState(false)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})
  const [diagnosticPatches, setDiagnosticPatches] = useState<Record<string, Partial<Router>>>({})

  const displayedRouters = routers.map((router) =>
    diagnosticPatches[router.id] ? { ...router, ...diagnosticPatches[router.id] } : router
  )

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
    if (result.mode === 'edit') {
      toast.success('Router updated')
      return
    }
    toast.success('Router created')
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
    if (result.outcome === 'deactivated') {
      toast.success('Router deactivated (active sessions exist)')
      return
    }
    toast.success('Router deleted')
  }

  const handleTest = async (router: Router) => {
    setTestResults((r) => ({ ...r, [router.id]: { status: 'testing' } }))
    try {
      const res = await adminAPI.testRouterConnection(router.id)
      if (res.status === 'online' || (res.success && !res.status)) {
        setTestResults((r) => ({
          ...r,
          [router.id]: { status: 'online', message: res.message || 'Router online' },
        }))
        setDiagnosticPatches((prev) => ({
          ...prev,
          [router.id]: { tunnelConnected: true, provisioningStatus: 'online' },
        }))
      } else if (res.status === 'tunnel_offline') {
        setTestResults((r) => ({
          ...r,
          [router.id]: {
            status: 'tunnel_offline',
            message: res.error || 'WireGuard tunnel offline (pending setup script execution)',
          },
        }))
        setDiagnosticPatches((prev) => ({
          ...prev,
          [router.id]: {
            tunnelConnected: false,
            provisioningStatus: router.lastHandshakeAt ? 'offline' : 'pending',
          },
        }))
      } else if (res.status === 'auth_failed') {
        setTestResults((r) => ({
          ...r,
          [router.id]: { status: 'auth_failed', message: res.error || 'Authentication failed' },
        }))
      } else if (res.status === 'unreachable') {
        setTestResults((r) => ({
          ...r,
          [router.id]: { status: 'unreachable', message: res.error || 'Router unreachable' },
        }))
      } else {
        setTestResults((r) => ({
          ...r,
          [router.id]: { status: 'unreachable', message: res.error || 'Connection failed' },
        }))
      }
    } catch {
      setTestResults((r) => ({
        ...r,
        [router.id]: { status: 'unreachable', message: 'Network error' },
      }))
    }
  }

  const isEditMode = modalMode === 'edit'

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-gray-900 via-indigo-900 to-purple-900 bg-clip-text text-transparent">
            Routers
          </h1>
          <p className="text-gray-500 mt-1 text-sm">Manage your MikroTik router fleet</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="p-2.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors disabled:opacity-50"
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm font-semibold rounded-xl hover:from-indigo-700 hover:to-purple-700 transition-all shadow-lg hover:shadow-xl"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Router
          </button>
        </div>
      </div>

      <div className="bg-white/70 backdrop-blur-sm rounded-2xl border border-white/50 shadow-xl overflow-hidden">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-gray-400">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
            <span className="text-sm">Loading routers…</span>
          </div>
        ) : displayedRouters.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-4 text-gray-400">
            <div className="w-16 h-16 bg-gradient-to-br from-indigo-100 to-purple-100 rounded-2xl flex items-center justify-center">
              <RouterIcon className="w-8 h-8 text-indigo-400" />
            </div>
            <div className="text-center">
              <p className="font-semibold text-gray-600">No routers yet</p>
              <p className="text-sm mt-1">Add your first router to get started</p>
            </div>
            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-xl hover:bg-indigo-700 transition-colors"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Add Router
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-100 bg-gradient-to-r from-gray-50 to-indigo-50/40">
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Name
                  </th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Location
                  </th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Host / Port
                  </th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Status
                  </th>
                  <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Connection
                  </th>
                  <th className="text-right text-xs font-semibold text-gray-500 uppercase tracking-wider px-6 py-4">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {displayedRouters.map((router) => {
                  const tr = testResults[router.id] ?? { status: 'idle' }
                  return (
                    <tr
                      key={router.id}
                      className="hover:bg-indigo-50/30 transition-colors duration-150 group"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
                            <RouterIcon className="w-4 h-4 text-white" />
                          </div>
                          <span className="font-semibold text-gray-900 text-sm">{router.name}</span>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 text-gray-600 text-sm">
                          <MapPin className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                          {router.location}
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 text-gray-600 text-sm font-mono">
                          <Server className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                          {router.host}:{router.port}
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <StatusBadge router={router} />
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleTest(router)}
                            disabled={tr.status === 'testing'}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-700 hover:bg-indigo-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={`Test connection for ${router.name}`}
                          >
                            {tr.status === 'testing' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wifi className="w-3.5 h-3.5" />
                            )}
                            {tr.status === 'testing' ? 'Testing…' : 'Test'}
                          </button>

                          {tr.status === 'online' && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 shadow-sm"
                              title={tr.message || 'Router online'}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Online
                            </span>
                          )}

                          {tr.status === 'tunnel_offline' && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-amber-50 text-amber-700 border-amber-200 shadow-sm"
                              title={tr.message || 'WireGuard tunnel offline - paste setup script in Winbox'}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Tunnel Offline (Pending Setup)
                            </span>
                          )}

                          {tr.status === 'auth_failed' && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-red-50 text-red-700 border-red-200 shadow-sm"
                              title={tr.message || 'Authentication error'}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Auth Error
                            </span>
                          )}

                          {tr.status === 'unreachable' && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full border bg-gray-100 text-gray-600 border-gray-300 shadow-sm"
                              title={tr.message || 'Router unreachable'}
                            >
                              <WifiOff className="w-3.5 h-3.5" />
                              Unreachable
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => void handleOpenProvisioning(router)}
                            className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                            title="Setup Script"
                            aria-label={`Setup Script for ${router.name}`}
                          >
                            <Terminal className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleOpenEdit(router)}
                            className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                            title="Edit router"
                            aria-label="Edit router"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(router)}
                            className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete router"
                            aria-label="Delete router"
                          >
                            <Trash2 className="w-4 h-4" />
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
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center">
                  <RouterIcon className="w-5 h-5 text-white" />
                </div>
                <h2 className="text-lg font-bold text-gray-900">
                  {isEditMode ? 'Edit Router' : 'Add Router'}
                </h2>
              </div>
              <button
                onClick={closeModal}
                aria-label="Close"
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
              <div>
                <label htmlFor="router-name-input" className="block text-sm font-medium text-gray-700 mb-1">
                  Router Name <span className="text-red-400">*</span>
                </label>
                <input
                  id="router-name-input"
                  type="text"
                  required
                  value={formValues.name}
                  onChange={field('name')}
                  placeholder="e.g. Main Office Router"
                  className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                />
              </div>

              <div>
                <label htmlFor="router-location-input" className="block text-sm font-medium text-gray-700 mb-1">
                  Location <span className="text-red-400">*</span>
                </label>
                <input
                  id="router-location-input"
                  type="text"
                  required
                  value={formValues.location}
                  onChange={field('location')}
                  placeholder="e.g. Block A, Floor 2"
                  className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={toggleAdvancedSettings}
                  aria-expanded={showAdvancedSettings}
                  className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors pt-1"
                >
                  {showAdvancedSettings ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  Advanced network settings
                </button>

                {showAdvancedSettings && (
                  <div className="mt-3 p-3 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <label htmlFor="router-host-input" className="block text-xs font-medium text-gray-700 mb-1">
                          Host / IP
                        </label>
                        <input
                          id="router-host-input"
                          type="text"
                          value={formValues.host}
                          onChange={field('host')}
                          placeholder="Auto-assigned WireGuard IP"
                          className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                        />
                      </div>
                      <div>
                        <label htmlFor="router-port-input" className="block text-xs font-medium text-gray-700 mb-1">
                          Port
                        </label>
                        <input
                          id="router-port-input"
                          type="number"
                          min={1}
                          max={65535}
                          value={formValues.port}
                          onChange={field('port')}
                          className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="router-username-input" className="block text-xs font-medium text-gray-700 mb-1">
                        Username
                      </label>
                      <input
                        id="router-username-input"
                        type="text"
                        autoComplete="username"
                        value={formValues.username}
                        onChange={field('username')}
                        placeholder="Auto-generated"
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                      />
                    </div>

                    <div>
                      <label htmlFor="router-password-input" className="block text-xs font-medium text-gray-700 mb-1">
                        Password
                        {isEditMode && (
                          <span className="text-gray-400 font-normal ml-1">(leave blank to keep current)</span>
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
                          className="w-full px-3 py-2 pr-9 border border-gray-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                          tabIndex={-1}
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-xl text-sm font-semibold hover:from-indigo-700 hover:to-purple-700 transition-all disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEditMode ? 'Save Changes' : 'Add Router'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ProvisioningScriptModal
        isOpen={provisioning.router !== null}
        router={provisioning.router}
        script={provisioning.script}
        oneLiner={provisioning.oneLiner}
        loading={provisioning.loading}
        error={provisioning.error}
        copiedTarget={provisioning.copiedTarget}
        onClose={closeProvisioning}
        onRetry={() => void handleRetryProvisioning()}
        onCopy={(target) => void handleCopyProvisioning(target)}
      />
    </div>
  )
}

export default RoutersManagement
