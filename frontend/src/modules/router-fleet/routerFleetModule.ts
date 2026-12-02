import type { CreateRouterData, Router } from '../../types'
import { createBrowserClipboard, createBrowserClock } from './browserAdapters'
import type {
  CopyProvisioningResult,
  DeleteRouterResult,
  LoadProvisioningResult,
  LoadRoutersResult,
  ProvisioningCopyTarget,
  ProvisioningRouterTarget,
  ProvisioningState,
  RouterFleetClipboard,
  RouterFleetClock,
  RouterFleetModule,
  RouterFleetRow,
  RouterFleetSnapshot,
  RouterFleetTransport,
  RouterFormValues,
  SubmitRouterResult,
  TunnelDiagnosticResult,
  TunnelDiagnosticState,
  UnifiedRouterStatus,
  UpdateRouterData,
} from './types'

export interface RouterFleetModuleDeps {
  transport: RouterFleetTransport
  clipboard?: RouterFleetClipboard
  clock?: RouterFleetClock
}

const COPIED_RESET_DELAY_MS = 2500

const EMPTY_FORM: RouterFormValues = {
  name: '',
  location: '',
  host: '',
  port: '8728',
  username: 'admin',
  password: '',
}

const IDLE_DIAGNOSTIC: TunnelDiagnosticState = { status: 'idle' }

const INITIAL_PROVISIONING: ProvisioningState = {
  router: null,
  script: '',
  oneLiner: '',
  loading: false,
  error: null,
  copiedTarget: null,
}

const INITIAL_SNAPSHOT: RouterFleetSnapshot = {
  routers: [],
  rows: [],
  diagnostics: {},
  loading: true,
  refreshing: false,
  modalOpen: false,
  modalMode: 'create',
  editingRouterId: null,
  formValues: EMPTY_FORM,
  showAdvancedSettings: false,
  submitting: false,
  provisioning: INITIAL_PROVISIONING,
}

function deriveUnifiedRouterStatus(
  router: Router,
  diagnostic: TunnelDiagnosticState
): UnifiedRouterStatus {
  const baseStatus: UnifiedRouterStatus =
    router.provisioningStatus ?? (router.isActive ? 'online' : 'inactive')

  if (diagnostic.status === 'auth_failed') {
    return 'auth_failed'
  }
  if (diagnostic.status === 'unreachable') {
    return 'unreachable'
  }
  if (diagnostic.status === 'tunnel_offline') {
    return router.lastHandshakeAt ? 'offline' : 'pending'
  }
  if (diagnostic.status === 'online') {
    return 'online'
  }
  return baseStatus
}

function buildRows(
  routers: Router[],
  diagnostics: Record<string, TunnelDiagnosticState>
): RouterFleetRow[] {
  return routers.map((router) => {
    const diagnostic = diagnostics[router.id] ?? IDLE_DIAGNOSTIC
    return {
      router,
      unifiedStatus: deriveUnifiedRouterStatus(router, diagnostic),
      diagnostic,
    }
  })
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== '' ? error.message : fallback
}

function parseOptionalPort(rawPort: string): { ok: true; value?: number } | { ok: false; error: string } {
  const trimmed = rawPort.trim()
  if (trimmed === '') {
    return { ok: true }
  }
  const parsed = Number(trimmed)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return { ok: false, error: 'Port must be a valid integer between 1 and 65535' }
  }
  return { ok: true, value: parsed }
}

function buildCreatePayload(
  formValues: RouterFormValues,
  showAdvancedSettings: boolean
): { ok: true; payload: CreateRouterData } | { ok: false; error: string } {
  const payload: CreateRouterData = {
    name: formValues.name,
    location: formValues.location,
    isActive: true,
  }
  if (!showAdvancedSettings) {
    return { ok: true, payload }
  }

  const portResult = parseOptionalPort(formValues.port)
  if (!portResult.ok) {
    return portResult
  }

  if (formValues.host) {
    payload.host = formValues.host
  }
  if (portResult.value !== undefined) {
    payload.port = portResult.value
  }
  if (formValues.username) {
    payload.username = formValues.username
  }
  if (formValues.password) {
    payload.password = formValues.password
  }

  return { ok: true, payload }
}

function buildEditPayload(
  formValues: RouterFormValues
): { ok: true; payload: UpdateRouterData } | { ok: false; error: string } {
  const portResult = parseOptionalPort(formValues.port)
  if (!portResult.ok || portResult.value === undefined) {
    return {
      ok: false,
      error: portResult.ok ? 'Port must be a valid integer between 1 and 65535' : portResult.error,
    }
  }

  const payload: UpdateRouterData = {
    name: formValues.name,
    location: formValues.location,
    host: formValues.host,
    port: portResult.value,
    username: formValues.username,
    isActive: true,
  }
  if (formValues.password) {
    payload.password = formValues.password
  }
  return { ok: true, payload }
}

function omitDiagnostic(
  diagnostics: Record<string, TunnelDiagnosticState>,
  routerId: string
): Record<string, TunnelDiagnosticState> {
  if (!(routerId in diagnostics)) {
    return diagnostics
  }
  const next = { ...diagnostics }
  delete next[routerId]
  return next
}

function toProvisioningTarget(router: ProvisioningRouterTarget): ProvisioningRouterTarget {
  return router.location !== undefined
    ? { id: router.id, name: router.name, location: router.location }
    : { id: router.id, name: router.name }
}

export function createRouterFleetModule(deps: RouterFleetModuleDeps): RouterFleetModule {
  const clipboard = deps.clipboard ?? createBrowserClipboard()
  const clock = deps.clock ?? createBrowserClock()
  let snapshot: RouterFleetSnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()
  let disposed = false
  let fleetEpoch = 0
  const routerTestVersions = new Map<string, number>()
  let copyResetCancel: (() => void) | null = null
  let provisioningRequestId = 0

  function bumpRouterTestVersion(routerId: string): number {
    const next = (routerTestVersions.get(routerId) ?? 0) + 1
    routerTestVersions.set(routerId, next)
    return next
  }

  function cancelCopyResetTimer() {
    if (copyResetCancel) {
      copyResetCancel()
      copyResetCancel = null
    }
  }

  function commit(patch: Partial<RouterFleetSnapshot>) {
    if (disposed) {
      return
    }
    const nextRouters = patch.routers ?? snapshot.routers
    const nextDiagnostics = patch.diagnostics ?? snapshot.diagnostics
    const shouldRebuildRows = patch.routers !== undefined || patch.diagnostics !== undefined
    snapshot = {
      ...snapshot,
      ...patch,
      ...(shouldRebuildRows ? { rows: buildRows(nextRouters, nextDiagnostics) } : {}),
    }
    for (const listener of listeners) {
      listener()
    }
  }

  async function loadProvisioningForTarget(
    router: ProvisioningRouterTarget
  ): Promise<LoadProvisioningResult> {
    if (disposed) {
      return { ok: false, error: 'Module disposed' }
    }
    cancelCopyResetTimer()
    provisioningRequestId += 1
    const requestId = provisioningRequestId
    const target = toProvisioningTarget(router)
    commit({
      provisioning: {
        router: target,
        script: '',
        oneLiner: '',
        loading: true,
        error: null,
        copiedTarget: null,
      },
    })
    try {
      const payload = await deps.transport.getProvisionScript(target.id)
      if (disposed || requestId !== provisioningRequestId) {
        return { ok: false, error: 'Provisioning request cancelled' }
      }
      commit({
        provisioning: {
          ...snapshot.provisioning,
          script: payload.script,
          oneLiner: payload.oneLiner,
          loading: false,
          error: null,
        },
      })
      return { ok: true, script: payload.script, oneLiner: payload.oneLiner }
    } catch (error) {
      if (disposed || requestId !== provisioningRequestId) {
        return { ok: false, error: 'Provisioning request cancelled' }
      }
      const message = getErrorMessage(error, 'Failed to load provisioning script')
      commit({
        provisioning: {
          ...snapshot.provisioning,
          script: '',
          oneLiner: '',
          loading: false,
          error: message,
        },
      })
      return { ok: false, error: message }
    }
  }

  async function fetchFleet(mode: 'load' | 'refresh'): Promise<LoadRoutersResult> {
    if (mode === 'refresh') {
      commit({ refreshing: true })
    }
    try {
      const routers = await deps.transport.getRouters()
      if (mode === 'refresh') {
        fleetEpoch += 1
      }
      commit({
        routers,
        loading: false,
        refreshing: false,
        ...(mode === 'refresh' ? { diagnostics: {} } : {}),
      })
      return { ok: true, routers }
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to load routers')
      commit({
        loading: false,
        refreshing: false,
      })
      return { ok: false, error: message }
    }
  }

  async function syncFleetAfterMutation(fallbackRouters: Router[]): Promise<void> {
    try {
      const routers = await deps.transport.getRouters()
      commit({ routers })
    } catch {
      commit({ routers: fallbackRouters })
    }
  }

  return {
    getSnapshot() {
      return snapshot
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    dispose() {
      disposed = true
      provisioningRequestId += 1
      cancelCopyResetTimer()
      listeners.clear()
    },

    loadRouters() {
      return fetchFleet('load')
    },

    refreshRouters() {
      return fetchFleet('refresh')
    },

    openCreateModal() {
      if (disposed) {
        return
      }
      commit({
        modalOpen: true,
        modalMode: 'create',
        editingRouterId: null,
        formValues: { ...EMPTY_FORM },
        showAdvancedSettings: false,
      })
    },

    openEditModal(router: Router) {
      if (disposed) {
        return
      }
      commit({
        modalOpen: true,
        modalMode: 'edit',
        editingRouterId: router.id,
        formValues: {
          name: router.name,
          location: router.location,
          host: router.host,
          port: String(router.port),
          username: router.username,
          password: '',
        },
        showAdvancedSettings: false,
      })
    },

    closeModal() {
      if (disposed) {
        return
      }
      commit({
        modalOpen: false,
        editingRouterId: null,
        showAdvancedSettings: false,
      })
    },

    setFormField(field, value) {
      if (disposed) {
        return
      }
      commit({
        formValues: {
          ...snapshot.formValues,
          [field]: value,
        },
      })
    },

    toggleAdvancedSettings() {
      if (disposed) {
        return
      }
      commit({ showAdvancedSettings: !snapshot.showAdvancedSettings })
    },

    async submitForm(): Promise<SubmitRouterResult> {
      if (disposed || snapshot.submitting) {
        return { ok: false, mode: snapshot.modalMode, error: 'Submission unavailable' }
      }
      const mode = snapshot.modalMode

      if (mode === 'edit') {
        const targetId = snapshot.editingRouterId
        if (!targetId) {
          return { ok: false, mode, error: 'No router selected for update' }
        }
        const builtEdit = buildEditPayload(snapshot.formValues)
        if (!builtEdit.ok) {
          return { ok: false, mode, error: builtEdit.error }
        }
        commit({ submitting: true })
        try {
          const updated = await deps.transport.updateRouter(targetId, builtEdit.payload)
          bumpRouterTestVersion(targetId)
          commit({
            modalOpen: false,
            editingRouterId: null,
            showAdvancedSettings: false,
            submitting: false,
            diagnostics: omitDiagnostic(snapshot.diagnostics, targetId),
          })
          await syncFleetAfterMutation(
            snapshot.routers.map((item) => (item.id === targetId ? updated : item))
          )
          return { ok: true, mode: 'edit', router: updated }
        } catch (error) {
          const message = getErrorMessage(error, 'Failed to update router')
          commit({ submitting: false })
          return { ok: false, mode, error: message }
        }
      }

      const built = buildCreatePayload(snapshot.formValues, snapshot.showAdvancedSettings)
      if (!built.ok) {
        return { ok: false, mode, error: built.error }
      }

      commit({ submitting: true })
      try {
        const created = await deps.transport.createRouter(built.payload)
        commit({
          modalOpen: false,
          editingRouterId: null,
          showAdvancedSettings: false,
          submitting: false,
        })
        void loadProvisioningForTarget(created)
        await syncFleetAfterMutation([...snapshot.routers, created])
        return { ok: true, mode: 'create', router: created }
      } catch (error) {
        const message = getErrorMessage(error, 'Failed to create router')
        commit({ submitting: false })
        return { ok: false, mode, error: message }
      }
    },

    async deleteRouter(routerId: string): Promise<DeleteRouterResult> {
      if (disposed) {
        return { ok: false, error: 'Module disposed' }
      }
      try {
        const outcome = await deps.transport.deleteRouter(routerId)
        bumpRouterTestVersion(routerId)
        commit({
          diagnostics: omitDiagnostic(snapshot.diagnostics, routerId),
        })
        const fallbackRouters =
          outcome === 'deleted'
            ? snapshot.routers.filter((item) => item.id !== routerId)
            : snapshot.routers.map((item) =>
                item.id === routerId
                  ? { ...item, isActive: false, provisioningStatus: 'inactive' as const }
                  : item
              )
        await syncFleetAfterMutation(fallbackRouters)
        return { ok: true, outcome, routerId }
      } catch (error) {
        return {
          ok: false,
          error: getErrorMessage(error, 'Failed to delete router'),
        }
      }
    },

    async testRouterConnection(routerId: string): Promise<TunnelDiagnosticResult> {
      if (disposed) {
        return { status: 'unreachable', message: 'Module disposed' }
      }
      const epoch = fleetEpoch
      const version = bumpRouterTestVersion(routerId)
      commit({
        diagnostics: {
          ...snapshot.diagnostics,
          [routerId]: { status: 'testing' },
        },
      })
      try {
        const result = await deps.transport.testRouterConnection(routerId)
        if (!disposed && epoch === fleetEpoch && routerTestVersions.get(routerId) === version) {
          commit({
            diagnostics: {
              ...snapshot.diagnostics,
              [routerId]: result,
            },
          })
        }
        return result
      } catch (error) {
        const result: TunnelDiagnosticResult = {
          status: 'unreachable',
          message: getErrorMessage(error, 'Network error'),
        }
        if (!disposed && epoch === fleetEpoch && routerTestVersions.get(routerId) === version) {
          commit({
            diagnostics: {
              ...snapshot.diagnostics,
              [routerId]: result,
            },
          })
        }
        return result
      }
    },

    openProvisioning(router: ProvisioningRouterTarget) {
      return loadProvisioningForTarget(router)
    },

    closeProvisioning() {
      if (disposed) {
        return
      }
      provisioningRequestId += 1
      cancelCopyResetTimer()
      commit({ provisioning: INITIAL_PROVISIONING })
    },

    retryProvisioning() {
      if (disposed || !snapshot.provisioning.router) {
        return Promise.resolve({ ok: false, error: 'No router selected for provisioning' })
      }
      return loadProvisioningForTarget(snapshot.provisioning.router)
    },

    async copyProvisioning(target: ProvisioningCopyTarget): Promise<CopyProvisioningResult> {
      if (disposed || !snapshot.provisioning.router) {
        return { ok: false, target, error: 'No router selected for provisioning' }
      }
      const text =
        target === 'command' ? snapshot.provisioning.oneLiner : snapshot.provisioning.script
      if (!text) {
        return { ok: false, target, error: 'Nothing to copy' }
      }
      try {
        await clipboard.writeText(text)
        if (disposed || !snapshot.provisioning.router) {
          return { ok: false, target, error: 'Provisioning closed' }
        }
        cancelCopyResetTimer()
        commit({
          provisioning: {
            ...snapshot.provisioning,
            copiedTarget: target,
          },
        })
        copyResetCancel = clock.setTimeout(() => {
          copyResetCancel = null
          if (!disposed && snapshot.provisioning.copiedTarget === target) {
            commit({
              provisioning: {
                ...snapshot.provisioning,
                copiedTarget: null,
              },
            })
          }
        }, COPIED_RESET_DELAY_MS)
        return { ok: true, target }
      } catch (error) {
        return {
          ok: false,
          target,
          error: getErrorMessage(error, 'Failed to copy to clipboard'),
        }
      }
    },
  }
}
