import type { CreateRouterData, Router } from '../../types'
import { buildCaptivePortalUrl, resolvePortalBaseUrl } from './browserAdapters'
import type {
  ConfigureHotspotResult,
  CopyProvisioningResult,
  DeleteRouterResult,
  LoadInterfacesResult,
  LoadProvisioningResult,
  LoadRoutersResult,
  PortalCopyResult,
  PortalCopySource,
  ProvisioningCopyTarget,
  ProvisioningRouterTarget,
  ProvisioningWizardMode,
  ProvisioningWizardState,
  ProvisioningWizardStep,
  RouterFleetClipboard,
  RouterFleetClock,
  RouterFleetModule,
  RouterFleetRow,
  RouterFleetSnapshot,
  RouterFleetTransport,
  RouterFormValues,
  RouterReadinessResult,
  RouterReadinessState,
  SubmitRouterResult,
  UnifiedRouterStatus,
  UpdateRouterData,
  WizardCheckInState,
  WizardConfigureState,
  WizardReadinessState,
} from './types'

export interface RouterFleetModuleDeps {
  transport: RouterFleetTransport
  clipboard: RouterFleetClipboard
  clock: RouterFleetClock
  portalBaseUrl?: string
}

const COPIED_RESET_DELAY_MS = 2500
const CHECKIN_POLL_INTERVAL_MS = 3000

const EMPTY_FORM: RouterFormValues = {
  name: '',
  location: '',
  host: '',
  port: '8728',
  username: 'admin',
  password: '',
}

const IDLE_READINESS_STATE: RouterReadinessState = { status: 'idle' }

const INITIAL_CHECKIN: WizardCheckInState = {
  status: 'waiting',
  diagnosticStatus: null,
  message: null,
}

const INITIAL_CONFIGURE: WizardConfigureState = {
  interfaces: [],
  interfacesLoading: false,
  interfacesError: null,
  selectedPorts: [],
  antiShare: false,
  submitting: false,
  submitError: null,
}

const INITIAL_READINESS: WizardReadinessState = {
  status: 'idle',
  result: null,
  error: null,
}

const INITIAL_WIZARD: ProvisioningWizardState = {
  open: false,
  mode: 'onboarding',
  step: 'identify',
  router: null,
  script: '',
  oneLiner: '',
  loading: false,
  error: null,
  submitError: null,
  copiedTarget: null,
  checkIn: INITIAL_CHECKIN,
  configure: INITIAL_CONFIGURE,
  readiness: INITIAL_READINESS,
}

const INITIAL_SNAPSHOT: RouterFleetSnapshot = {
  routers: [],
  rows: [],
  diagnostics: {},
  highlightedRouterId: null,
  loading: true,
  refreshing: false,
  modalOpen: false,
  modalMode: 'create',
  editingRouterId: null,
  formValues: EMPTY_FORM,
  showAdvancedSettings: false,
  submitting: false,
  wizard: INITIAL_WIZARD,
  portalQrRouter: null,
  portalCopiedSource: null,
}

function deriveBaseRouterStatus(router: Router): UnifiedRouterStatus {
  if (router.provisioningStatus) {
    return router.provisioningStatus
  }
  if (!router.isActive) {
    return 'inactive'
  }
  if (router.tunnelConnected === false) {
    return router.lastHandshakeAt ? 'offline' : 'pending'
  }
  if (router.tunnelConnected === true) {
    return router.configuredAt ? 'online' : 'unconfigured'
  }
  if (router.configuredAt === null) {
    return 'unconfigured'
  }
  return 'online'
}

function deriveUnifiedRouterStatus(
  router: Router,
  diagnostic: RouterReadinessState
): UnifiedRouterStatus {
  const baseStatus = deriveBaseRouterStatus(router)
  if (baseStatus === 'inactive') {
    return 'inactive'
  }

  if (diagnostic.status === 'auth_failed') {
    return 'auth_failed'
  }
  if (diagnostic.status === 'unreachable') {
    return 'unreachable'
  }
  if (diagnostic.status === 'tunnel_offline') {
    return router.lastHandshakeAt ? 'offline' : 'pending'
  }
  if (diagnostic.status === 'unconfigured') {
    return 'unconfigured'
  }
  if (diagnostic.status === 'online') {
    return 'online'
  }
  return baseStatus
}

function buildRows(
  routers: Router[],
  diagnostics: Record<string, RouterReadinessState>
): RouterFleetRow[] {
  return routers.map((router) => {
    const diagnostic = diagnostics[router.id] ?? IDLE_READINESS_STATE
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
  const name = formValues.name.trim()
  if (name === '') {
    return { ok: false, error: 'Router name is required' }
  }
  const location = formValues.location.trim()
  if (location === '') {
    return { ok: false, error: 'Location is required' }
  }

  const payload: CreateRouterData = {
    name,
    location,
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

function omitReadiness(
  diagnostics: Record<string, RouterReadinessState>,
  routerId: string
): Record<string, RouterReadinessState> {
  if (!(routerId in diagnostics)) {
    return diagnostics
  }
  const next = { ...diagnostics }
  delete next[routerId]
  return next
}

function clearTimer(cancel: (() => void) | null): null {
  if (cancel) {
    cancel()
  }
  return null
}

function toProvisioningTarget(router: ProvisioningRouterTarget): ProvisioningRouterTarget {
  return {
    id: router.id,
    name: router.name,
    ...(router.location !== undefined ? { location: router.location } : {}),
    ...(router.portalUrl !== undefined ? { portalUrl: router.portalUrl } : {}),
  }
}

export function createRouterFleetModule(deps: RouterFleetModuleDeps): RouterFleetModule {
  const { clipboard, clock } = deps
  const portalBaseUrl = deps.portalBaseUrl ?? resolvePortalBaseUrl()
  let snapshot: RouterFleetSnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()
  let disposed = false
  let fleetEpoch = 0
  const routerTestVersions = new Map<string, number>()
  let copyResetCancel: (() => void) | null = null
  let portalCopyResetCancel: (() => void) | null = null
  let checkInPollCancel: (() => void) | null = null
  let provisioningRequestId = 0
  let interfacesRequestId = 0
  let readinessRequestId = 0
  let checkInPollSessionId = 0

  function bumpRouterTestVersion(routerId: string): number {
    const next = (routerTestVersions.get(routerId) ?? 0) + 1
    routerTestVersions.set(routerId, next)
    return next
  }

  function isActiveWizardTarget(step: ProvisioningWizardStep, routerId?: string): boolean {
    return (
      !disposed &&
      snapshot.wizard.open &&
      snapshot.wizard.step === step &&
      (routerId === undefined || snapshot.wizard.router?.id === routerId)
    )
  }

  function stopCheckInPolling() {
    checkInPollSessionId += 1
    checkInPollCancel = clearTimer(checkInPollCancel)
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

  function scheduleCheckInPoll(routerId: string, sessionId: number) {
    if (sessionId !== checkInPollSessionId || !isActiveWizardTarget('provision', routerId)) {
      return
    }
    checkInPollCancel = clearTimer(checkInPollCancel)
    checkInPollCancel = clock.setTimeout(() => {
      checkInPollCancel = null
      void runCheckInPoll(routerId, sessionId)
    }, CHECKIN_POLL_INTERVAL_MS)
  }

  async function runCheckInPoll(routerId: string, sessionId: number): Promise<void> {
    if (sessionId !== checkInPollSessionId || !isActiveWizardTarget('provision', routerId)) {
      return
    }

    commit({
      wizard: {
        ...snapshot.wizard,
        checkIn: {
          ...snapshot.wizard.checkIn,
          status: 'checking',
        },
      },
    })

    let result: RouterReadinessResult
    try {
      result = await deps.transport.checkRouterReadiness(routerId)
    } catch (error) {
      result = {
        status: 'unreachable',
        message: getErrorMessage(error, 'Network error'),
      }
    }

    if (sessionId !== checkInPollSessionId || !isActiveWizardTarget('provision', routerId)) {
      return
    }

    const isCheckInConnected = result.checks
      ? result.checks.tunnel.passed && result.checks.api.passed
      : result.status === 'online' || result.status === 'unconfigured'

    if (isCheckInConnected) {
      bumpRouterTestVersion(routerId)
      commit({
        diagnostics: {
          ...snapshot.diagnostics,
          [routerId]: result,
        },
        wizard: {
          ...snapshot.wizard,
          checkIn: {
            status: 'connected',
            diagnosticStatus: result.status,
            message: result.message,
          },
        },
      })
      return
    }

    commit({
      wizard: {
        ...snapshot.wizard,
        checkIn: {
          status: 'waiting',
          diagnosticStatus: result.status,
          message: result.message,
        },
      },
    })
    scheduleCheckInPoll(routerId, sessionId)
  }

  async function loadProvisioningForTarget(
    router: ProvisioningRouterTarget,
    mode: ProvisioningWizardMode = 'onboarding'
  ): Promise<LoadProvisioningResult> {
    if (disposed) {
      return { ok: false, error: 'Module disposed' }
    }
    copyResetCancel = clearTimer(copyResetCancel)
    stopCheckInPolling()
    provisioningRequestId += 1
    interfacesRequestId += 1
    readinessRequestId += 1
    const requestId = provisioningRequestId
    const pollSessionId = checkInPollSessionId
    const target = toProvisioningTarget(router)
    commit({
      modalOpen: false,
      editingRouterId: null,
      showAdvancedSettings: false,
      submitting: false,
      wizard: {
        open: true,
        mode,
        step: 'provision',
        router: target,
        script: '',
        oneLiner: '',
        loading: true,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: INITIAL_CHECKIN,
        configure: INITIAL_CONFIGURE,
        readiness: INITIAL_READINESS,
      },
    })
    try {
      const payload = await deps.transport.getProvisionScript(target.id)
      if (disposed || requestId !== provisioningRequestId) {
        return { ok: false, error: 'Provisioning request cancelled' }
      }
      commit({
        wizard: {
          ...snapshot.wizard,
          script: payload.script,
          oneLiner: payload.oneLiner,
          loading: false,
          error: null,
        },
      })
      scheduleCheckInPoll(target.id, pollSessionId)
      return { ok: true, script: payload.script, oneLiner: payload.oneLiner }
    } catch (error) {
      if (disposed || requestId !== provisioningRequestId) {
        return { ok: false, error: 'Provisioning request cancelled' }
      }
      const message = getErrorMessage(error, 'Failed to load provisioning script')
      commit({
        wizard: {
          ...snapshot.wizard,
          script: '',
          oneLiner: '',
          loading: false,
          error: message,
        },
      })
      return { ok: false, error: message }
    }
  }

  async function fetchFleet(
    mode: 'load' | 'refresh',
    options?: { preserveHighlight?: boolean }
  ): Promise<LoadRoutersResult> {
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
        ...(mode === 'refresh'
          ? {
              diagnostics: {},
              ...(options?.preserveHighlight ? {} : { highlightedRouterId: null }),
            }
          : {}),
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

  async function loadInterfacesForTarget(routerId: string): Promise<LoadInterfacesResult> {
    if (disposed) {
      return { ok: false, error: 'Module disposed' }
    }
    interfacesRequestId += 1
    const requestId = interfacesRequestId
    commit({
      wizard: {
        ...snapshot.wizard,
        configure: {
          ...snapshot.wizard.configure,
          interfacesLoading: true,
          interfacesError: null,
        },
      },
    })
    try {
      const interfaces = await deps.transport.getRouterInterfaces(routerId)
      if (requestId !== interfacesRequestId || !isActiveWizardTarget('configure', routerId)) {
        return { ok: false, error: 'Interface discovery cancelled' }
      }
      const allowedNames = new Set(
        interfaces.filter((iface) => !iface.isWan).map((iface) => iface.name)
      )
      const filteredSelected = snapshot.wizard.configure.selectedPorts.filter((port) =>
        allowedNames.has(port)
      )
      commit({
        wizard: {
          ...snapshot.wizard,
          configure: {
            ...snapshot.wizard.configure,
            interfaces,
            interfacesLoading: false,
            interfacesError: null,
            selectedPorts: filteredSelected,
          },
        },
      })
      return { ok: true, interfaces }
    } catch (error) {
      if (requestId !== interfacesRequestId || !isActiveWizardTarget('configure', routerId)) {
        return { ok: false, error: 'Interface discovery cancelled' }
      }
      const message = getErrorMessage(error, 'Failed to inspect router interfaces')
      commit({
        wizard: {
          ...snapshot.wizard,
          configure: {
            ...snapshot.wizard.configure,
            interfacesLoading: false,
            interfacesError: message,
          },
        },
      })
      return { ok: false, error: message }
    }
  }

  async function runReadinessForTarget(routerId: string): Promise<RouterReadinessResult> {
    if (disposed) {
      return { status: 'unreachable', message: 'Module disposed', ready: false }
    }
    readinessRequestId += 1
    const requestId = readinessRequestId
    const epoch = fleetEpoch
    const version = bumpRouterTestVersion(routerId)
    commit({
      wizard: {
        ...snapshot.wizard,
        readiness: {
          status: 'checking',
          result: null,
          error: null,
        },
      },
    })

    let result: RouterReadinessResult
    try {
      result = await deps.transport.checkRouterReadiness(routerId)
    } catch (error) {
      result = {
        status: 'unreachable',
        message: getErrorMessage(error, 'Failed to check router readiness'),
        ready: false,
      }
    }

    if (requestId !== readinessRequestId || !isActiveWizardTarget('done', routerId)) {
      return result
    }

    const nextDiagnostics =
      epoch === fleetEpoch && routerTestVersions.get(routerId) === version
        ? { ...snapshot.diagnostics, [routerId]: result }
        : snapshot.diagnostics

    commit({
      diagnostics: nextDiagnostics,
      wizard: {
        ...snapshot.wizard,
        readiness: {
          status: 'done',
          result,
          error: result.status === 'unreachable' && !result.checks ? result.message : null,
        },
      },
    })
    return result
  }

  async function runFleetReadinessCheck(routerId: string): Promise<RouterReadinessResult> {
    if (disposed) {
      return { status: 'unreachable', message: 'Module disposed', ready: false }
    }
    const epoch = fleetEpoch
    const version = bumpRouterTestVersion(routerId)
    commit({
      diagnostics: {
        ...snapshot.diagnostics,
        [routerId]: { status: 'testing' },
      },
    })
    let result: RouterReadinessResult
    try {
      result = await deps.transport.checkRouterReadiness(routerId)
    } catch (error) {
      result = {
        status: 'unreachable',
        message: getErrorMessage(error, 'Network error'),
      }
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

  function openConfigureStepForRouter(
    router: Router,
    mode: ProvisioningWizardMode
  ): Promise<LoadInterfacesResult> {
    if (disposed) {
      return Promise.resolve({ ok: false, error: 'Module disposed' })
    }
    copyResetCancel = clearTimer(copyResetCancel)
    stopCheckInPolling()
    provisioningRequestId += 1
    interfacesRequestId += 1
    readinessRequestId += 1
    const target = toProvisioningTarget(router)
    commit({
      modalOpen: false,
      editingRouterId: null,
      showAdvancedSettings: false,
      submitting: false,
      wizard: {
        open: true,
        mode,
        step: 'configure',
        router: target,
        script: '',
        oneLiner: '',
        loading: false,
        error: null,
        submitError: null,
        copiedTarget: null,
        checkIn: {
          status: 'connected',
          diagnosticStatus: mode === 'reconfigure' ? 'online' : 'unconfigured',
          message:
            mode === 'reconfigure'
              ? 'Router provisioned'
              : 'WireGuard tunnel and RouterOS API verified',
        },
        configure: {
          ...INITIAL_CONFIGURE,
          selectedPorts: router.hotspotPorts ? [...router.hotspotPorts] : [],
          antiShare: Boolean(router.antiShare),
        },
        readiness: INITIAL_READINESS,
      },
    })
    return loadInterfacesForTarget(router.id)
  }

  function resetWizardToIdentify() {
    copyResetCancel = clearTimer(copyResetCancel)
    if (snapshot.portalCopiedSource === 'wizard') {
      portalCopyResetCancel = clearTimer(portalCopyResetCancel)
    }
    stopCheckInPolling()
    provisioningRequestId += 1
    interfacesRequestId += 1
    readinessRequestId += 1
    commit({
      modalOpen: false,
      modalMode: 'create',
      editingRouterId: null,
      formValues: { ...EMPTY_FORM },
      showAdvancedSettings: false,
      submitting: false,
      ...(snapshot.portalCopiedSource === 'wizard' ? { portalCopiedSource: null } : {}),
      wizard: {
        ...INITIAL_WIZARD,
        open: true,
        step: 'identify',
      },
    })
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
      interfacesRequestId += 1
      readinessRequestId += 1
      copyResetCancel = clearTimer(copyResetCancel)
      portalCopyResetCancel = clearTimer(portalCopyResetCancel)
      stopCheckInPolling()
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
      resetWizardToIdentify()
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
        ...(snapshot.wizard.open && snapshot.wizard.submitError
          ? {
              wizard: {
                ...snapshot.wizard,
                submitError: null,
              },
            }
          : {}),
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
      const mode = snapshot.modalOpen ? snapshot.modalMode : 'create'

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
            diagnostics: omitReadiness(snapshot.diagnostics, targetId),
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
        if (snapshot.wizard.open) {
          commit({
            wizard: {
              ...snapshot.wizard,
              submitError: built.error,
            },
          })
        }
        return { ok: false, mode: 'create', error: built.error }
      }

      commit({
        submitting: true,
        ...(snapshot.wizard.open
          ? {
              wizard: {
                ...snapshot.wizard,
                submitError: null,
              },
            }
          : {}),
      })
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
        commit({
          submitting: false,
          ...(snapshot.wizard.open
            ? {
                wizard: {
                  ...snapshot.wizard,
                  submitError: message,
                },
              }
            : {}),
        })
        return { ok: false, mode: 'create', error: message }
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
          diagnostics: omitReadiness(snapshot.diagnostics, routerId),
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

    checkRouterReadiness(routerId: string): Promise<RouterReadinessResult> {
      return runFleetReadinessCheck(routerId)
    },

    openProvisioning(router: ProvisioningRouterTarget) {
      return loadProvisioningForTarget(router, 'onboarding')
    },

    resumeSetup(router: Router) {
      const diagnostic = snapshot.diagnostics[router.id] ?? IDLE_READINESS_STATE
      const status = deriveUnifiedRouterStatus(router, diagnostic)
      if (status === 'unconfigured' || router.provisioningStatus === 'unconfigured') {
        return openConfigureStepForRouter(router, 'resume')
      }
      return loadProvisioningForTarget(router, 'resume')
    },

    reconfigureRouter(router: Router) {
      return openConfigureStepForRouter(router, 'reconfigure')
    },

    closeProvisioning() {
      if (disposed) {
        return
      }
      provisioningRequestId += 1
      interfacesRequestId += 1
      readinessRequestId += 1
      copyResetCancel = clearTimer(copyResetCancel)
      if (snapshot.portalCopiedSource === 'wizard') {
        portalCopyResetCancel = clearTimer(portalCopyResetCancel)
      }
      stopCheckInPolling()
      commit({
        formValues: { ...EMPTY_FORM },
        showAdvancedSettings: false,
        submitting: false,
        ...(snapshot.portalCopiedSource === 'wizard' ? { portalCopiedSource: null } : {}),
        wizard: INITIAL_WIZARD,
      })
    },

    retryProvisioning() {
      if (disposed || !snapshot.wizard.router) {
        return Promise.resolve({ ok: false, error: 'No router selected for provisioning' })
      }
      return loadProvisioningForTarget(snapshot.wizard.router, snapshot.wizard.mode ?? 'onboarding')
    },

    async copyProvisioning(target: ProvisioningCopyTarget): Promise<CopyProvisioningResult> {
      if (disposed || !snapshot.wizard.router) {
        return { ok: false, target, error: 'No router selected for provisioning' }
      }
      const text =
        target === 'command' ? snapshot.wizard.oneLiner : snapshot.wizard.script
      if (!text) {
        return { ok: false, target, error: 'Nothing to copy' }
      }
      try {
        await clipboard.writeText(text)
        if (disposed || !snapshot.wizard.router) {
          return { ok: false, target, error: 'Provisioning closed' }
        }
        copyResetCancel = clearTimer(copyResetCancel)
        commit({
          wizard: {
            ...snapshot.wizard,
            copiedTarget: target,
          },
        })
        copyResetCancel = clock.setTimeout(() => {
          copyResetCancel = null
          if (!disposed && snapshot.wizard.copiedTarget === target) {
            commit({
              wizard: {
                ...snapshot.wizard,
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

    continueWizard() {
      if (disposed || !snapshot.wizard.open || snapshot.wizard.step !== 'provision') {
        return false
      }
      if (snapshot.wizard.checkIn.status !== 'connected') {
        return false
      }
      stopCheckInPolling()
      const routerId = snapshot.wizard.router?.id
      const matchedRouter = routerId
        ? snapshot.routers.find((r) => r.id === routerId)
        : undefined
      commit({
        wizard: {
          ...snapshot.wizard,
          step: 'configure',
          configure: {
            ...INITIAL_CONFIGURE,
            selectedPorts: matchedRouter?.hotspotPorts ? [...matchedRouter.hotspotPorts] : [],
            antiShare: Boolean(matchedRouter?.antiShare),
          },
        },
      })
      if (routerId) {
        void loadInterfacesForTarget(routerId)
      }
      return true
    },

    loadWizardInterfaces() {
      const routerId = snapshot.wizard.router?.id
      if (disposed || !snapshot.wizard.open || !routerId) {
        return Promise.resolve({ ok: false, error: 'No router selected for configuration' })
      }
      return loadInterfacesForTarget(routerId)
    },

    toggleHotspotPort(portName: string) {
      if (!isActiveWizardTarget('configure') || snapshot.wizard.configure.submitting) {
        return
      }
      const targetIface = snapshot.wizard.configure.interfaces.find(
        (iface) => iface.name === portName
      )
      if (targetIface?.isWan) {
        return
      }
      const current = snapshot.wizard.configure.selectedPorts
      const next = current.includes(portName)
        ? current.filter((port) => port !== portName)
        : [...current, portName]
      commit({
        wizard: {
          ...snapshot.wizard,
          configure: {
            ...snapshot.wizard.configure,
            selectedPorts: next,
            submitError: null,
          },
        },
      })
    },

    setWizardAntiShare(enabled: boolean) {
      if (!isActiveWizardTarget('configure') || snapshot.wizard.configure.submitting) {
        return
      }
      commit({
        wizard: {
          ...snapshot.wizard,
          configure: {
            ...snapshot.wizard.configure,
            antiShare: enabled,
            submitError: null,
          },
        },
      })
    },

    async submitHotspotConfiguration(): Promise<ConfigureHotspotResult> {
      const routerId = snapshot.wizard.router?.id
      if (
        !isActiveWizardTarget('configure') ||
        !routerId ||
        snapshot.wizard.configure.submitting
      ) {
        return { ok: false, error: 'Hotspot configuration unavailable' }
      }
      const wanPorts = new Set(
        snapshot.wizard.configure.interfaces
          .filter((iface) => iface.isWan)
          .map((iface) => iface.name)
      )
      const validPorts = snapshot.wizard.configure.selectedPorts.filter(
        (port) => !wanPorts.has(port)
      )
      if (validPorts.length === 0) {
        const message = 'Select at least one user-facing port'
        commit({
          wizard: {
            ...snapshot.wizard,
            configure: {
              ...snapshot.wizard.configure,
              submitError: message,
            },
          },
        })
        return { ok: false, error: message }
      }

      const antiShare = snapshot.wizard.configure.antiShare
      commit({
        wizard: {
          ...snapshot.wizard,
          configure: {
            ...snapshot.wizard.configure,
            submitting: true,
            submitError: null,
          },
        },
      })

      try {
        const updated = await deps.transport.configureHotspot(routerId, {
          ports: validPorts,
          antiShare,
        })
        if (disposed || !snapshot.wizard.open || snapshot.wizard.router?.id !== routerId) {
          return { ok: false, error: 'Configuration cancelled' }
        }
        const updatedWithStatus: Router =
          updated.configuredAt &&
          updated.isActive &&
          (!updated.provisioningStatus ||
            updated.provisioningStatus === 'unconfigured' ||
            updated.provisioningStatus === 'pending')
            ? { ...updated, provisioningStatus: 'online' }
            : updated
        const nextRouters = snapshot.routers.map((item) =>
          item.id === routerId ? updatedWithStatus : item
        )
        const nextWizardRouter =
          updated.portalUrl && snapshot.wizard.router
            ? { ...snapshot.wizard.router, portalUrl: updated.portalUrl }
            : snapshot.wizard.router
        commit({
          routers: nextRouters,
          diagnostics: omitReadiness(snapshot.diagnostics, routerId),
          wizard: {
            ...snapshot.wizard,
            step: 'done',
            router: nextWizardRouter,
            configure: {
              ...snapshot.wizard.configure,
              selectedPorts: updated.hotspotPorts ? [...updated.hotspotPorts] : validPorts,
              antiShare: Boolean(updated.antiShare ?? antiShare),
              submitting: false,
              submitError: null,
            },
            readiness: INITIAL_READINESS,
          },
        })
        void runReadinessForTarget(routerId)
        await syncFleetAfterMutation(nextRouters)
        return { ok: true, router: updated }
      } catch (error) {
        if (disposed || !snapshot.wizard.open || snapshot.wizard.router?.id !== routerId) {
          return { ok: false, error: 'Configuration cancelled' }
        }
        const message = getErrorMessage(error, 'Failed to configure hotspot')
        commit({
          wizard: {
            ...snapshot.wizard,
            configure: {
              ...snapshot.wizard.configure,
              submitting: false,
              submitError: message,
            },
          },
        })
        return { ok: false, error: message }
      }
    },

    runWizardReadiness() {
      const routerId = snapshot.wizard.router?.id
      if (!isActiveWizardTarget('done') || !routerId) {
        return Promise.resolve({
          status: 'unreachable' as const,
          message: 'No router selected for readiness check',
          ready: false,
        })
      }
      return runReadinessForTarget(routerId)
    },

    addAnotherRouter() {
      if (disposed) {
        return
      }
      resetWizardToIdentify()
    },

    async goToRouter() {
      if (disposed) {
        return { ok: false, error: 'Module disposed' }
      }
      const targetId = snapshot.wizard.router?.id ?? null
      provisioningRequestId += 1
      interfacesRequestId += 1
      readinessRequestId += 1
      copyResetCancel = clearTimer(copyResetCancel)
      if (snapshot.portalCopiedSource === 'wizard') {
        portalCopyResetCancel = clearTimer(portalCopyResetCancel)
      }
      stopCheckInPolling()
      commit({
        formValues: { ...EMPTY_FORM },
        showAdvancedSettings: false,
        submitting: false,
        highlightedRouterId: targetId,
        ...(snapshot.portalCopiedSource === 'wizard' ? { portalCopiedSource: null } : {}),
        wizard: INITIAL_WIZARD,
      })
      return fetchFleet('refresh', { preserveHighlight: true })
    },

    getPortalUrl(routerOrId: string | { id: string; portalUrl?: string }) {
      const routerId = typeof routerOrId === 'string' ? routerOrId : routerOrId.id
      const explicitPortalUrl =
        typeof routerOrId === 'object' && routerOrId !== null ? routerOrId.portalUrl : undefined
      if (explicitPortalUrl) {
        return explicitPortalUrl
      }
      const matchedRouter = snapshot.routers.find((item) => item.id === routerId)
      if (matchedRouter?.portalUrl) {
        return matchedRouter.portalUrl
      }
      if (snapshot.portalQrRouter?.id === routerId && snapshot.portalQrRouter.portalUrl) {
        return snapshot.portalQrRouter.portalUrl
      }
      if (snapshot.wizard.router?.id === routerId && snapshot.wizard.router.portalUrl) {
        return snapshot.wizard.router.portalUrl
      }
      return buildCaptivePortalUrl(routerId, portalBaseUrl)
    },

    openPortalQr(router: ProvisioningRouterTarget) {
      if (disposed) {
        return
      }
      portalCopyResetCancel = clearTimer(portalCopyResetCancel)
      commit({
        portalQrRouter: toProvisioningTarget(router),
        portalCopiedSource: null,
      })
    },

    closePortalQr() {
      if (disposed) {
        return
      }
      portalCopyResetCancel = clearTimer(portalCopyResetCancel)
      commit({
        portalQrRouter: null,
        portalCopiedSource: null,
      })
    },

    async copyPortalUrl(url: string, source: PortalCopySource): Promise<PortalCopyResult> {
      if (disposed || !url) {
        return { ok: false, url, source, error: 'Nothing to copy' }
      }
      try {
        await clipboard.writeText(url)
        const targetOpen =
          source === 'fleet' ? Boolean(snapshot.portalQrRouter) : snapshot.wizard.open
        if (disposed || !targetOpen) {
          return { ok: false, url, source, error: 'Portal view closed' }
        }
        portalCopyResetCancel = clearTimer(portalCopyResetCancel)
        commit({ portalCopiedSource: source })
        portalCopyResetCancel = clock.setTimeout(() => {
          portalCopyResetCancel = null
          if (!disposed && snapshot.portalCopiedSource === source) {
            commit({ portalCopiedSource: null })
          }
        }, COPIED_RESET_DELAY_MS)
        return { ok: true, url, source }
      } catch (error) {
        return {
          ok: false,
          url,
          source,
          error: getErrorMessage(error, 'Failed to copy to clipboard'),
        }
      }
    },
  }
}
