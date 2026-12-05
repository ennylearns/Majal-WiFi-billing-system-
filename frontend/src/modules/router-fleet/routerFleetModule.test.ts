import { describe, expect, it } from 'vitest'
import { createRouterFleetModule } from './routerFleetModule'
import type {
  DeleteRouterOutcome,
  ProvisioningScriptPayload,
  RouterFleetClipboard,
  RouterFleetClock,
  RouterFleetTransport,
  RouterReadinessResult,
  UpdateRouterData,
} from './types'
import type {
  ConfigureHotspotPayload,
  CreateRouterData,
  Router,
  RouterInterface,
} from '../../types'

const routerA: Router = {
  id: 'router-1',
  name: 'Nairobi Main',
  location: 'HQ Server Room',
  host: '10.250.0.2',
  port: 8728,
  username: 'router_api_1',
  isActive: true,
  provisioningStatus: 'online',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}

const routerB: Router = {
  id: 'router-2',
  name: 'Mombasa Branch',
  location: 'Coast Hub',
  host: '10.250.0.3',
  port: 8728,
  username: 'router_api_2',
  isActive: true,
  provisioningStatus: 'pending',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}

function createMemoryTransport(overrides?: {
  routers?: Router[]
  getRouters?: () => Promise<Router[]>
  createRouter?: (data: CreateRouterData) => Promise<Router>
  updateRouter?: (id: string, data: UpdateRouterData) => Promise<Router>
  deleteRouter?: (id: string) => Promise<DeleteRouterOutcome>
  checkRouterReadiness?: (id: string) => Promise<RouterReadinessResult>
  getProvisionScript?: (id: string) => Promise<ProvisioningScriptPayload>
  getRouterInterfaces?: (id: string) => Promise<RouterInterface[]>
  configureHotspot?: (id: string, payload: ConfigureHotspotPayload) => Promise<Router>
}) {
  let storedRouters = [...(overrides?.routers ?? [routerA, routerB])]
  const createCalls: CreateRouterData[] = []
  const updateCalls: Array<{ id: string; data: UpdateRouterData }> = []
  const deleteCalls: string[] = []
  const testCalls: string[] = []
  const provisionCalls: string[] = []
  const interfaceCalls: string[] = []
  const configureCalls: Array<{ id: string; payload: ConfigureHotspotPayload }> = []
  let getCalls = 0

  const transport: RouterFleetTransport = {
    async getRouters() {
      getCalls += 1
      if (overrides?.getRouters) {
        return overrides.getRouters()
      }
      return [...storedRouters]
    },
    async createRouter(data) {
      createCalls.push(data)
      if (overrides?.createRouter) {
        return overrides.createRouter(data)
      }
      const created: Router = {
        id: `router-${storedRouters.length + 1}`,
        name: data.name,
        location: data.location,
        host: data.host ?? '10.250.0.10',
        port: data.port ?? 8728,
        username: data.username ?? 'auto_user',
        isActive: data.isActive ?? true,
        provisioningStatus: 'pending',
        createdAt: '2026-01-02',
        updatedAt: '2026-01-02',
      }
      storedRouters = [...storedRouters, created]
      return created
    },
    async updateRouter(id, data) {
      updateCalls.push({ id, data })
      if (overrides?.updateRouter) {
        return overrides.updateRouter(id, data)
      }
      const existing = storedRouters.find((r) => r.id === id) ?? routerA
      const updated: Router = { ...existing, ...data, id }
      storedRouters = storedRouters.map((r) => (r.id === id ? updated : r))
      return updated
    },
    async deleteRouter(id) {
      deleteCalls.push(id)
      if (overrides?.deleteRouter) {
        return overrides.deleteRouter(id)
      }
      storedRouters = storedRouters.filter((r) => r.id !== id)
      return 'deleted'
    },
    async checkRouterReadiness(id) {
      testCalls.push(id)
      if (overrides?.checkRouterReadiness) {
        return overrides.checkRouterReadiness(id)
      }
      return {
        status: 'online',
        message: 'All 5 router readiness checks passed',
        ready: true,
        boardModel: 'RB750Gr3',
        routerOsVersion: '7.16.2 (stable)',
        checks: {
          tunnel: { passed: true, detail: 'WireGuard tunnel active' },
          api: {
            passed: true,
            detail: 'Connected to RB750Gr3 (RouterOS 7.16.2 (stable))',
            boardModel: 'RB750Gr3',
            routerOsVersion: '7.16.2 (stable)',
          },
          hotspot: { passed: true, detail: 'majal-hotspot active' },
          redirect: { passed: true, detail: 'Walled garden configured' },
          loginPage: { passed: true, detail: 'login.html matches' },
        },
      }
    },
    async getProvisionScript(id) {
      provisionCalls.push(id)
      if (overrides?.getProvisionScript) {
        return overrides.getProvisionScript(id)
      }
      return {
        script: `/interface wireguard add name=wg-${id}`,
        oneLiner: `/tool fetch url="https://api.majal.test/${id}.rsc"`,
      }
    },
    async getRouterInterfaces(id) {
      interfaceCalls.push(id)
      if (overrides?.getRouterInterfaces) {
        return overrides.getRouterInterfaces(id)
      }
      return [
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
        { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
      ]
    },
    async configureHotspot(id, payload) {
      configureCalls.push({ id, payload })
      if (overrides?.configureHotspot) {
        const updated = await overrides.configureHotspot(id, payload)
        storedRouters = storedRouters.map((r) => (r.id === id ? updated : r))
        return updated
      }
      const existing = storedRouters.find((r) => r.id === id) ?? routerA
      const updated: Router = {
        ...existing,
        id,
        hotspotPorts: [...payload.ports],
        antiShare: payload.antiShare,
        configuredAt: '2026-12-05T12:00:00.000Z',
        ...(existing.isActive ? { provisioningStatus: 'online' as const } : {}),
      }
      storedRouters = storedRouters.map((r) => (r.id === id ? updated : r))
      return updated
    },
  }

  return {
    transport,
    createCalls,
    updateCalls,
    deleteCalls,
    testCalls,
    provisionCalls,
    interfaceCalls,
    configureCalls,
    getGetCalls: () => getCalls,
    setStoredRouters: (next: Router[]) => {
      storedRouters = next
    },
  }
}

function createFakeClipboard(shouldRejectWith?: Error) {
  const writes: string[] = []
  const clipboard: RouterFleetClipboard = {
    async writeText(text) {
      if (shouldRejectWith) {
        throw shouldRejectWith
      }
      writes.push(text)
    },
  }
  return { clipboard, writes }
}

function createFakeClock() {
  let nextId = 1
  const timers = new Map<number, { callback: () => void; ms: number }>()
  const cancelledIds: number[] = []

  const clock: RouterFleetClock = {
    setTimeout(callback, ms) {
      const id = nextId++
      timers.set(id, { callback, ms })
      return () => {
        if (timers.delete(id)) {
          cancelledIds.push(id)
        }
      }
    },
  }

  return {
    clock,
    getPendingTimers: () => Array.from(timers.entries()).map(([id, entry]) => ({ id, ...entry })),
    getCancelledIds: () => [...cancelledIds],
    runLatestTimer: () => {
      const entries = Array.from(timers.entries())
      const last = entries[entries.length - 1]
      if (!last) {
        return
      }
      timers.delete(last[0])
      last[1].callback()
    },
  }
}

function createTestModule(
  transport: RouterFleetTransport,
  overrides?: { clipboard?: RouterFleetClipboard; clock?: RouterFleetClock }
) {
  return createRouterFleetModule({
    transport,
    clipboard: overrides?.clipboard ?? createFakeClipboard().clipboard,
    clock: overrides?.clock ?? createFakeClock().clock,
  })
}

describe('routerFleetModule', () => {
  it('loads the router fleet, handles manual refresh, and surfaces load errors cleanly', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createTestModule(harness.transport)

    expect(mod.getSnapshot().loading).toBe(true)
    expect(mod.getSnapshot().refreshing).toBe(false)
    expect(mod.getSnapshot().routers).toEqual([])

    const loadResult = await mod.loadRouters()
    expect(loadResult).toEqual({ ok: true, routers: [routerA] })
    expect(mod.getSnapshot().loading).toBe(false)
    expect(mod.getSnapshot().routers).toEqual([routerA])

    harness.setStoredRouters([routerA, routerB])
    const refreshPromise = mod.refreshRouters()
    expect(mod.getSnapshot().refreshing).toBe(true)
    expect(mod.getSnapshot().loading).toBe(false)

    const refreshResult = await refreshPromise
    expect(refreshResult).toEqual({ ok: true, routers: [routerA, routerB] })
    expect(mod.getSnapshot().refreshing).toBe(false)
    expect(mod.getSnapshot().routers).toEqual([routerA, routerB])

    const failingTransport = createMemoryTransport({
      getRouters: async () => {
        throw new Error('Network timeout')
      },
    })
    const failingMod = createTestModule(failingTransport.transport)
    await expect(failingMod.loadRouters()).resolves.toEqual({ ok: false, error: 'Network timeout' })
    expect(failingMod.getSnapshot().loading).toBe(false)
    await expect(failingMod.refreshRouters()).resolves.toEqual({
      ok: false,
      error: 'Network timeout',
    })
    expect(failingMod.getSnapshot().refreshing).toBe(false)
  })

  it('creates routers with collapsed or expanded advanced network settings and normalizes payloads', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    mod.openCreateModal()
    expect(mod.getSnapshot().modalOpen).toBe(false)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('identify')
    expect(mod.getSnapshot().showAdvancedSettings).toBe(false)

    mod.setFormField('name', 'Kisumu Hub')
    mod.setFormField('location', 'Kisumu CBD')

    const simpleResult = await mod.submitForm()
    expect(harness.createCalls[0]).toEqual({
      name: 'Kisumu Hub',
      location: 'Kisumu CBD',
      isActive: true,
    })
    expect(simpleResult.ok).toBe(true)
    if (simpleResult.ok && simpleResult.mode === 'create') {
      expect(simpleResult.router.name).toBe('Kisumu Hub')
    }
    expect(mod.getSnapshot().modalOpen).toBe(false)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('provision')
    expect(mod.getSnapshot().wizard.router?.name).toBe('Kisumu Hub')
    expect(mod.getSnapshot().routers).toHaveLength(2)

    mod.closeProvisioning()

    mod.openCreateModal()
    mod.toggleAdvancedSettings()
    expect(mod.getSnapshot().showAdvancedSettings).toBe(true)
    mod.setFormField('name', 'Eldoret Hub')
    mod.setFormField('location', 'Eldoret')
    mod.setFormField('host', '10.250.0.55')
    mod.setFormField('port', '8729')
    mod.setFormField('username', 'custom_api')
    mod.setFormField('password', 'secret-pass')

    const advancedResult = await mod.submitForm()
    expect(advancedResult.ok).toBe(true)
    expect(harness.createCalls[1]).toEqual({
      name: 'Eldoret Hub',
      location: 'Eldoret',
      isActive: true,
      host: '10.250.0.55',
      port: 8729,
      username: 'custom_api',
      password: 'secret-pass',
    })
    expect(mod.getSnapshot().wizard.step).toBe('provision')

    mod.openCreateModal()
    mod.toggleAdvancedSettings()
    mod.closeProvisioning()
    expect(mod.getSnapshot().wizard.open).toBe(false)
    expect(mod.getSnapshot().showAdvancedSettings).toBe(false)
  })

  it('edits routers with collapsed advanced settings by default, preserves host/port/username, and omits blank password', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    mod.openEditModal(routerA)
    expect(mod.getSnapshot().modalOpen).toBe(true)
    expect(mod.getSnapshot().modalMode).toBe('edit')
    expect(mod.getSnapshot().showAdvancedSettings).toBe(false)
    expect(mod.getSnapshot().formValues).toEqual({
      name: routerA.name,
      location: routerA.location,
      host: routerA.host,
      port: '8728',
      username: routerA.username,
      password: '',
    })

    mod.setFormField('name', 'Nairobi HQ')
    const editWithoutPassword = await mod.submitForm()
    expect(editWithoutPassword.ok).toBe(true)
    if (editWithoutPassword.ok && editWithoutPassword.mode === 'edit') {
      expect(editWithoutPassword.router.name).toBe('Nairobi HQ')
    }
    expect(harness.updateCalls[0]).toEqual({
      id: 'router-1',
      data: {
        name: 'Nairobi HQ',
        location: 'HQ Server Room',
        host: '10.250.0.2',
        port: 8728,
        username: 'router_api_1',
        isActive: true,
      },
    })
    expect(mod.getSnapshot().modalOpen).toBe(false)

    mod.openEditModal(mod.getSnapshot().routers[0])
    mod.toggleAdvancedSettings()
    mod.setFormField('port', '8730')
    mod.setFormField('password', 'rotated-secret')
    const editWithPassword = await mod.submitForm()
    expect(editWithPassword.ok).toBe(true)
    expect(harness.updateCalls[1]).toEqual({
      id: 'router-1',
      data: {
        name: 'Nairobi HQ',
        location: 'HQ Server Room',
        host: '10.250.0.2',
        port: 8730,
        username: 'router_api_1',
        isActive: true,
        password: 'rotated-secret',
      },
    })
  })

  it('keeps modal open and returns typed errors when validation or submission fails', async () => {
    const harness = createMemoryTransport({
      routers: [routerA],
      createRouter: async () => {
        throw new Error('Create failed on server')
      },
      updateRouter: async () => {
        throw new Error('Update failed on server')
      },
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    mod.openCreateModal()
    mod.setFormField('name', '   ')
    mod.setFormField('location', 'Loc')
    const missingName = await mod.submitForm()
    expect(missingName).toEqual({
      ok: false,
      mode: 'create',
      error: 'Router name is required',
    })
    expect(harness.createCalls).toHaveLength(0)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('identify')

    mod.setFormField('name', 'Test')
    mod.setFormField('location', '  ')
    const missingLocation = await mod.submitForm()
    expect(missingLocation).toEqual({
      ok: false,
      mode: 'create',
      error: 'Location is required',
    })
    expect(harness.createCalls).toHaveLength(0)

    mod.toggleAdvancedSettings()
    mod.setFormField('location', 'Loc')
    mod.setFormField('port', '70000')
    const invalidPort = await mod.submitForm()
    expect(invalidPort).toEqual({
      ok: false,
      mode: 'create',
      error: 'Port must be a valid integer between 1 and 65535',
    })
    expect(harness.createCalls).toHaveLength(0)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('identify')

    mod.setFormField('port', '8728')
    const createFail = await mod.submitForm()
    expect(createFail).toEqual({
      ok: false,
      mode: 'create',
      error: 'Create failed on server',
    })
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('identify')
    expect(mod.getSnapshot().wizard.submitError).toBe('Create failed on server')
    expect(mod.getSnapshot().submitting).toBe(false)
    mod.closeProvisioning()

    mod.openEditModal(routerA)
    const editFail = await mod.submitForm()
    expect(editFail).toEqual({
      ok: false,
      mode: 'edit',
      error: 'Update failed on server',
    })
    expect(mod.getSnapshot().modalOpen).toBe(true)
    expect(mod.getSnapshot().submitting).toBe(false)
  })

  it('distinguishes deleted vs deactivated outcomes and surfaces delete errors', async () => {
    let deleteCount = 0
    const harness = createMemoryTransport({
      routers: [routerA, routerB],
      deleteRouter: async (id) => {
        deleteCount += 1
        if (deleteCount === 1) {
          harness.setStoredRouters([
            { ...routerA, isActive: false, provisioningStatus: 'inactive' },
            routerB,
          ])
          return 'deactivated'
        }
        if (deleteCount === 2) {
          harness.setStoredRouters([{ ...routerA, isActive: false, provisioningStatus: 'inactive' }])
          return 'deleted'
        }
        throw new Error(`Cannot delete ${id}`)
      },
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    const deactivatedResult = await mod.deleteRouter('router-1')
    expect(deactivatedResult).toEqual({
      ok: true,
      outcome: 'deactivated',
      routerId: 'router-1',
    })
    expect(mod.getSnapshot().routers[0].isActive).toBe(false)

    const deletedResult = await mod.deleteRouter('router-2')
    expect(deletedResult).toEqual({
      ok: true,
      outcome: 'deleted',
      routerId: 'router-2',
    })
    expect(mod.getSnapshot().routers).toHaveLength(1)

    const errorResult = await mod.deleteRouter('router-1')
    expect(errorResult).toEqual({
      ok: false,
      error: 'Cannot delete router-1',
    })
  })

  it('notifies subscribers on state changes and ignores updates after dispose', async () => {
    let resolveLoad!: (routers: Router[]) => void
    const harness = createMemoryTransport({
      getRouters: () =>
        new Promise((resolve) => {
          resolveLoad = resolve
        }),
    })
    const mod = createTestModule(harness.transport)
    let notifications = 0
    const unsubscribe = mod.subscribe(() => {
      notifications += 1
    })

    const loadPromise = mod.loadRouters()
    mod.openCreateModal()
    expect(notifications).toBe(1)

    unsubscribe()
    mod.closeModal()
    expect(notifications).toBe(1)

    let postDisposeNotifications = 0
    mod.subscribe(() => {
      postDisposeNotifications += 1
    })
    mod.dispose()

    resolveLoad([routerA])
    await loadPromise
    expect(postDisposeNotifications).toBe(0)
    expect(mod.getSnapshot().routers).toEqual([])
  })

  it('tracks per-router in-flight diagnostics, reconciles unified status, and maps unexpected errors to unreachable', async () => {
    const routerOfflineWithHandshake: Router = {
      ...routerB,
      id: 'router-3',
      name: 'Kisumu Edge',
      provisioningStatus: 'online',
      lastHandshakeAt: '2026-01-01T12:00:00Z',
    }
    const routerInactiveFallback: Router = {
      ...routerB,
      id: 'router-4',
      name: 'Eldoret Backup',
      provisioningStatus: undefined,
      isActive: false,
    }

    let resolveTestA!: (res: RouterReadinessResult) => void
    let resolveTestB!: (res: RouterReadinessResult) => void
    let callIndex = 0
    const harness = createMemoryTransport({
      routers: [routerA, routerB, routerOfflineWithHandshake, routerInactiveFallback],
      checkRouterReadiness: async (id) => {
        callIndex += 1
        if (callIndex === 1) {
          return new Promise((resolve) => {
            resolveTestA = resolve
          })
        }
        if (callIndex === 2) {
          return new Promise((resolve) => {
            resolveTestB = resolve
          })
        }
        if (id === 'router-3') {
          return { status: 'tunnel_offline', message: 'WireGuard tunnel offline' }
        }
        if (id === 'router-1') {
          return { status: 'unreachable', message: 'Router unreachable' }
        }
        throw new Error('Socket hang up')
      },
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    expect(mod.getSnapshot().rows.map((r) => r.unifiedStatus)).toEqual([
      'online',
      'pending',
      'online',
      'inactive',
    ])

    const promiseA = mod.checkRouterReadiness('router-1')
    const promiseB = mod.checkRouterReadiness('router-2')

    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({ status: 'testing' })
    expect(mod.getSnapshot().rows[1].diagnostic).toEqual({ status: 'testing' })

    resolveTestA({ status: 'auth_failed', message: 'Invalid credentials' })
    await expect(promiseA).resolves.toEqual({
      status: 'auth_failed',
      message: 'Invalid credentials',
    })

    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('auth_failed')
    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({
      status: 'auth_failed',
      message: 'Invalid credentials',
    })
    expect(mod.getSnapshot().rows[1].diagnostic).toEqual({ status: 'testing' })

    resolveTestB({ status: 'online', message: 'Router connected successfully' })
    await expect(promiseB).resolves.toEqual({
      status: 'online',
      message: 'Router connected successfully',
    })
    expect(mod.getSnapshot().rows[1].unifiedStatus).toBe('online')

    await expect(mod.checkRouterReadiness('router-3')).resolves.toEqual({
      status: 'tunnel_offline',
      message: 'WireGuard tunnel offline',
    })
    expect(mod.getSnapshot().rows[2].unifiedStatus).toBe('offline')

    await expect(mod.checkRouterReadiness('router-1')).resolves.toEqual({
      status: 'unreachable',
      message: 'Router unreachable',
    })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('unreachable')

    await expect(mod.checkRouterReadiness('router-4')).resolves.toEqual({
      status: 'unreachable',
      message: 'Socket hang up',
    })
    expect(mod.getSnapshot().rows[3].unifiedStatus).toBe('inactive')
    expect(mod.getSnapshot().rows[3].diagnostic).toEqual({
      status: 'unreachable',
      message: 'Socket hang up',
    })
  })

  it('keeps inactive routers in inactive unifiedStatus regardless of readiness diagnostic status', async () => {
    const inactiveRouter: Router = {
      ...routerA,
      id: 'router-inactive',
      isActive: false,
      provisioningStatus: 'inactive',
    }
    let nextResult: RouterReadinessResult = { status: 'online', message: 'Online' }
    const harness = createMemoryTransport({
      routers: [inactiveRouter],
      checkRouterReadiness: async () => nextResult,
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    await mod.checkRouterReadiness('router-inactive')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('inactive')

    nextResult = { status: 'auth_failed', message: 'Bad auth' }
    await mod.checkRouterReadiness('router-inactive')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('inactive')
  })

  it('resolves tunnel_offline without lastHandshakeAt to pending and clears stale diagnostics on edit, delete, and refresh', async () => {
    const routerNoHandshake: Router = {
      ...routerA,
      id: 'router-1',
      provisioningStatus: 'online',
      lastHandshakeAt: null,
    }
    let failEdit = true
    let failDelete = true
    let resolveInFlightTest!: (res: RouterReadinessResult) => void
    let testCallCount = 0

    const harness = createMemoryTransport({
      routers: [routerNoHandshake, routerB],
      checkRouterReadiness: async (id) => {
        testCallCount += 1
        if (testCallCount === 1) {
          return { status: 'tunnel_offline', message: 'WireGuard tunnel offline' }
        }
        if (testCallCount === 2) {
          return { status: 'auth_failed', message: 'Bad password' }
        }
        if (testCallCount === 3) {
          return { status: 'auth_failed', message: 'Old auth failure' }
        }
        if (id === 'router-1') {
          return new Promise((resolve) => {
            resolveInFlightTest = resolve
          })
        }
        return { status: 'online', message: 'Router online' }
      },
      updateRouter: async (id, data) => {
        if (failEdit) {
          throw new Error('Edit failed')
        }
        return { ...routerNoHandshake, ...data, id }
      },
      deleteRouter: async (id) => {
        if (failDelete) {
          throw new Error(`Delete blocked for ${id}`)
        }
        harness.setStoredRouters([routerNoHandshake])
        return 'deactivated'
      },
    })

    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    await mod.checkRouterReadiness('router-1')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('pending')

    await mod.checkRouterReadiness('router-2')
    expect(mod.getSnapshot().rows[1].unifiedStatus).toBe('auth_failed')

    mod.openEditModal(routerNoHandshake)
    mod.setFormField('name', 'Nairobi Edited')
    await expect(mod.submitForm()).resolves.toMatchObject({ ok: false })
    expect(mod.getSnapshot().rows[0].diagnostic.status).toBe('tunnel_offline')

    failEdit = false
    await expect(mod.submitForm()).resolves.toMatchObject({ ok: true, mode: 'edit' })
    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({ status: 'idle' })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('online')
    expect(mod.getSnapshot().rows[1].diagnostic).toEqual({
      status: 'auth_failed',
      message: 'Bad password',
    })

    await expect(mod.deleteRouter('router-2')).resolves.toMatchObject({ ok: false })
    expect(mod.getSnapshot().rows[1].diagnostic.status).toBe('auth_failed')

    failDelete = false
    await expect(mod.deleteRouter('router-2')).resolves.toEqual({
      ok: true,
      outcome: 'deactivated',
      routerId: 'router-2',
    })
    expect(mod.getSnapshot().diagnostics['router-2']).toBeUndefined()

    harness.setStoredRouters([routerNoHandshake, routerB])
    await mod.refreshRouters()
    await mod.checkRouterReadiness('router-1')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('auth_failed')

    const staleInFlight = mod.checkRouterReadiness('router-1')
    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({ status: 'testing' })

    await mod.refreshRouters()
    expect(mod.getSnapshot().diagnostics).toEqual({})
    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({ status: 'idle' })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('online')

    resolveInFlightTest({ status: 'unreachable', message: 'Stale error' })
    await staleInFlight
    expect(mod.getSnapshot().diagnostics).toEqual({})
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('online')
  })

  it('transitions wizard from Step 1 to Step 2 after creating a router and does not open wizard on edit', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    mod.openCreateModal()
    mod.setFormField('name', 'Kisumu Hub')
    mod.setFormField('location', 'Kisumu CBD')
    const createResult = await mod.submitForm()

    expect(createResult.ok).toBe(true)
    expect(harness.provisionCalls).toEqual(['router-2'])
    expect(mod.getSnapshot().wizard).toEqual({
      open: true,
      mode: 'onboarding',
      step: 'provision',
      router: { id: 'router-2', name: 'Kisumu Hub', location: 'Kisumu CBD' },
      script: '/interface wireguard add name=wg-router-2',
      oneLiner: '/tool fetch url="https://api.majal.test/router-2.rsc"',
      loading: false,
      error: null,
      submitError: null,
      copiedTarget: null,
      checkIn: {
        status: 'waiting',
        diagnosticStatus: null,
        message: null,
      },
      configure: {
        interfaces: [],
        interfacesLoading: false,
        interfacesError: null,
        selectedPorts: [],
        antiShare: false,
        submitting: false,
        submitError: null,
      },
      readiness: {
        status: 'idle',
        result: null,
        error: null,
      },
    })

    mod.closeProvisioning()
    expect(mod.getSnapshot().wizard.open).toBe(false)
    expect(mod.getSnapshot().wizard.router).toBeNull()

    mod.openEditModal(routerA)
    mod.setFormField('name', 'Nairobi Updated')
    await mod.submitForm()
    expect(mod.getSnapshot().wizard.open).toBe(false)
    expect(mod.getSnapshot().wizard.router).toBeNull()
    expect(harness.provisionCalls).toEqual(['router-2'])
  })

  it('handles provisioning load errors, retry recovery, and guards against stale async responses', async () => {
    let resolveFirst!: (value: ProvisioningScriptPayload) => void
    let callCount = 0
    const harness = createMemoryTransport({
      routers: [routerA, routerB],
      getProvisionScript: (id) => {
        callCount += 1
        if (callCount === 1) {
          return new Promise((resolve) => {
            resolveFirst = resolve
          })
        }
        if (callCount === 2) {
          return Promise.reject(new Error('Script unavailable'))
        }
        return Promise.resolve({
          script: `/interface wireguard add name=wg-${id}`,
          oneLiner: `/tool fetch url="https://api.majal.test/${id}.rsc"`,
        })
      },
    })
    const mod = createTestModule(harness.transport)

    const staleOpen = mod.openProvisioning(routerA)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('provision')
    expect(mod.getSnapshot().wizard.loading).toBe(true)
    expect(mod.getSnapshot().wizard.router?.id).toBe('router-1')

    const failedOpen = mod.openProvisioning(routerB)
    resolveFirst({ script: 'stale script', oneLiner: 'stale one-liner' })
    await staleOpen
    await failedOpen

    expect(mod.getSnapshot().wizard).toMatchObject({
      open: true,
      step: 'provision',
      router: { id: 'router-2', name: 'Mombasa Branch', location: 'Coast Hub' },
      script: '',
      oneLiner: '',
      loading: false,
      error: 'Script unavailable',
      copiedTarget: null,
    })

    const retryResult = await mod.retryProvisioning()
    expect(retryResult).toEqual({
      ok: true,
      script: '/interface wireguard add name=wg-router-2',
      oneLiner: '/tool fetch url="https://api.majal.test/router-2.rsc"',
    })
    expect(mod.getSnapshot().wizard.error).toBeNull()
    expect(mod.getSnapshot().wizard.script).toBe('/interface wireguard add name=wg-router-2')

    let resolveBeforeClose!: (value: ProvisioningScriptPayload) => void
    const closeRaceHarness = createMemoryTransport({
      getProvisionScript: () =>
        new Promise((resolve) => {
          resolveBeforeClose = resolve
        }),
    })
    const closeRaceMod = createTestModule(closeRaceHarness.transport)
    const pendingBeforeClose = closeRaceMod.openProvisioning(routerA)
    closeRaceMod.closeProvisioning()
    resolveBeforeClose({ script: 'should-be-ignored', oneLiner: 'ignored' })
    await pendingBeforeClose
    expect(closeRaceMod.getSnapshot().wizard.open).toBe(false)
    expect(closeRaceMod.getSnapshot().wizard.router).toBeNull()
    expect(closeRaceMod.getSnapshot().wizard.script).toBe('')
  })

  it('copies one-liner and script, resets copiedTarget after 2500ms, and cancels copy timers independently of check-in poll', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const fakeClipboard = createFakeClipboard()
    const fakeClock = createFakeClock()
    const mod = createRouterFleetModule({
      transport: harness.transport,
      clipboard: fakeClipboard.clipboard,
      clock: fakeClock.clock,
    })

    await mod.openProvisioning(routerA)
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000])

    const cmdResult = await mod.copyProvisioning('command')
    expect(cmdResult).toEqual({ ok: true, target: 'command' })
    expect(fakeClipboard.writes[0]).toBe('/tool fetch url="https://api.majal.test/router-1.rsc"')
    expect(mod.getSnapshot().wizard.copiedTarget).toBe('command')
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000, 2500])

    const scriptResult = await mod.copyProvisioning('script')
    expect(scriptResult).toEqual({ ok: true, target: 'script' })
    expect(fakeClipboard.writes[1]).toBe('/interface wireguard add name=wg-router-1')
    expect(mod.getSnapshot().wizard.copiedTarget).toBe('script')
    expect(fakeClock.getCancelledIds()).toEqual([2])
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000, 2500])

    fakeClock.runLatestTimer()
    expect(mod.getSnapshot().wizard.copiedTarget).toBeNull()
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000])

    await mod.copyProvisioning('command')
    expect(mod.getSnapshot().wizard.copiedTarget).toBe('command')
    expect(fakeClock.getPendingTimers()).toHaveLength(2)
    mod.closeProvisioning()
    expect(fakeClock.getPendingTimers()).toHaveLength(0)

    await mod.openProvisioning(routerA)
    await mod.copyProvisioning('script')
    expect(fakeClock.getPendingTimers()).toHaveLength(2)
    mod.dispose()
    expect(fakeClock.getPendingTimers()).toHaveLength(0)

    const failingClipboard = createFakeClipboard(new Error('Permission denied'))
    const failingMod = createRouterFleetModule({
      transport: harness.transport,
      clipboard: failingClipboard.clipboard,
      clock: fakeClock.clock,
    })
    await failingMod.openProvisioning(routerA)
    const failCopy = await failingMod.copyProvisioning('script')
    expect(failCopy).toEqual({
      ok: false,
      target: 'script',
      error: 'Permission denied',
    })
    expect(failingMod.getSnapshot().wizard.copiedTarget).toBeNull()
  })

  it('polls router check-in every 3 seconds via clock, unlocks Continue when tunnel and API pass even if unconfigured, and cancels polling on close or dispose', async () => {
    let pollAttempt = 0
    const harness = createMemoryTransport({
      routers: [routerB],
      checkRouterReadiness: async () => {
        pollAttempt += 1
        if (pollAttempt === 1) {
          return {
            status: 'tunnel_offline',
            message: 'WireGuard tunnel offline (no recent handshake from router)',
          }
        }
        if (pollAttempt === 2) {
          return {
            status: 'auth_failed',
            message: 'cannot log in: invalid user name or password',
          }
        }
        return {
          status: 'unconfigured',
          ready: false,
          boardModel: 'RB750Gr3',
          routerOsVersion: '7.16.2 (stable)',
          message: 'Hotspot not configured',
          checks: {
            tunnel: { passed: true, detail: 'WireGuard tunnel active' },
            api: {
              passed: true,
              detail: 'Connected to RB750Gr3 (RouterOS 7.16.2 (stable))',
              boardModel: 'RB750Gr3',
              routerOsVersion: '7.16.2 (stable)',
            },
            hotspot: { passed: false, detail: 'Hotspot server not configured' },
            redirect: { passed: false, detail: 'Walled garden missing' },
            loginPage: { passed: false, detail: 'login.html missing' },
          },
        }
      },
    })
    const fakeClock = createFakeClock()
    const mod = createTestModule(harness.transport, { clock: fakeClock.clock })

    await mod.openProvisioning(routerB)
    expect(harness.testCalls).toEqual([])
    expect(mod.getSnapshot().wizard.checkIn).toEqual({
      status: 'waiting',
      diagnosticStatus: null,
      message: null,
    })
    expect(mod.continueWizard()).toBe(false)
    expect(mod.getSnapshot().wizard.step).toBe('provision')
    expect(fakeClock.getPendingTimers()).toHaveLength(1)
    expect(fakeClock.getPendingTimers()[0].ms).toBe(3000)

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve()
      }
    }

    fakeClock.runLatestTimer()
    await flushMicrotasks()
    expect(harness.testCalls).toEqual(['router-2'])
    expect(mod.getSnapshot().wizard.checkIn).toEqual({
      status: 'waiting',
      diagnosticStatus: 'tunnel_offline',
      message: 'WireGuard tunnel offline (no recent handshake from router)',
    })
    expect(mod.continueWizard()).toBe(false)
    expect(fakeClock.getPendingTimers()).toHaveLength(1)

    fakeClock.runLatestTimer()
    await flushMicrotasks()
    expect(harness.testCalls).toEqual(['router-2', 'router-2'])
    expect(mod.getSnapshot().wizard.checkIn).toEqual({
      status: 'waiting',
      diagnosticStatus: 'auth_failed',
      message: 'cannot log in: invalid user name or password',
    })
    expect(fakeClock.getPendingTimers()).toHaveLength(1)

    fakeClock.runLatestTimer()
    await flushMicrotasks()
    expect(harness.testCalls).toEqual(['router-2', 'router-2', 'router-2'])
    expect(mod.getSnapshot().wizard.checkIn).toEqual({
      status: 'connected',
      diagnosticStatus: 'unconfigured',
      message: 'Hotspot not configured',
    })
    expect(fakeClock.getPendingTimers()).toHaveLength(0)

    expect(mod.continueWizard()).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('configure')
    expect(mod.continueWizard()).toBe(false)
    expect(mod.getSnapshot().wizard.step).toBe('configure')

    let resolveInFlightPoll!: (result: RouterReadinessResult) => void
    const latePollHarness = createMemoryTransport({
      routers: [routerB],
      checkRouterReadiness: () =>
        new Promise((resolve) => {
          resolveInFlightPoll = resolve
        }),
    })
    const lateClock = createFakeClock()
    const lateMod = createTestModule(latePollHarness.transport, { clock: lateClock.clock })
    await lateMod.openProvisioning(routerB)
    lateClock.runLatestTimer()
    expect(lateMod.getSnapshot().wizard.checkIn.status).toBe('checking')
    lateMod.closeProvisioning()
    resolveInFlightPoll({ status: 'online', message: 'Late online' })
    await flushMicrotasks()
    expect(lateMod.getSnapshot().wizard.open).toBe(false)
    expect(lateClock.getPendingTimers()).toHaveLength(0)

    const disposeClock = createFakeClock()
    const disposeMod = createTestModule(harness.transport, { clock: disposeClock.clock })
    await disposeMod.openProvisioning(routerB)
    expect(disposeClock.getPendingTimers()).toHaveLength(1)
    disposeMod.dispose()
    expect(disposeClock.getPendingTimers()).toHaveLength(0)
  })

  it('auto-fetches interfaces on Step 3, blocks WAN port selection, retries interface errors, and submits Hotspot configuration to advance to Step 4', async () => {
    let ifaceAttempt = 0
    let failConfigureOnce = true
    const harness = createMemoryTransport({
      routers: [routerB],
      checkRouterReadiness: async () => ({ status: 'online', message: 'Connected', ready: true }),
      getRouterInterfaces: async () => {
        ifaceAttempt += 1
        if (ifaceAttempt === 1) {
          throw new Error('RouterOS API timed out')
        }
        return [
          { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
          { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
          { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: null },
        ]
      },
      configureHotspot: async (id, payload) => {
        if (failConfigureOnce) {
          failConfigureOnce = false
          throw new Error('Bridge update failed')
        }
        return {
          ...routerB,
          id,
          hotspotPorts: payload.ports,
          antiShare: payload.antiShare,
          configuredAt: '2026-12-05T12:00:00.000Z',
        }
      },
    })
    const fakeClock = createFakeClock()
    const mod = createTestModule(harness.transport, { clock: fakeClock.clock })
    await mod.loadRouters()
    await mod.openProvisioning(routerB)

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve()
      }
    }

    fakeClock.runLatestTimer()
    await flushMicrotasks()
    expect(mod.getSnapshot().wizard.checkIn.status).toBe('connected')

    expect(mod.continueWizard()).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('configure')
    await flushMicrotasks()

    expect(harness.interfaceCalls).toEqual(['router-2'])
    expect(mod.getSnapshot().wizard.configure.interfacesLoading).toBe(false)
    expect(mod.getSnapshot().wizard.configure.interfacesError).toBe('RouterOS API timed out')

    const retryResult = await mod.loadWizardInterfaces()
    expect(retryResult.ok).toBe(true)
    expect(mod.getSnapshot().wizard.configure.interfacesError).toBeNull()
    expect(mod.getSnapshot().wizard.configure.interfaces).toHaveLength(3)

    mod.toggleHotspotPort('ether1')
    expect(mod.getSnapshot().wizard.configure.selectedPorts).toEqual([])

    const emptySubmit = await mod.submitHotspotConfiguration()
    expect(emptySubmit).toEqual({
      ok: false,
      error: 'Select at least one user-facing port',
    })
    expect(mod.getSnapshot().wizard.configure.submitError).toBe(
      'Select at least one user-facing port'
    )

    mod.toggleHotspotPort('ether2')
    mod.toggleHotspotPort('wlan1')
    mod.setWizardAntiShare(true)
    expect(mod.getSnapshot().wizard.configure.selectedPorts).toEqual(['ether2', 'wlan1'])
    expect(mod.getSnapshot().wizard.configure.antiShare).toBe(true)

    const failedSubmit = await mod.submitHotspotConfiguration()
    expect(failedSubmit).toEqual({ ok: false, error: 'Bridge update failed' })
    expect(mod.getSnapshot().wizard.step).toBe('configure')
    expect(mod.getSnapshot().wizard.configure.submitError).toBe('Bridge update failed')

    const okSubmit = await mod.submitHotspotConfiguration()
    expect(okSubmit.ok).toBe(true)
    expect(harness.configureCalls).toEqual([
      { id: 'router-2', payload: { ports: ['ether2', 'wlan1'], antiShare: true } },
      { id: 'router-2', payload: { ports: ['ether2', 'wlan1'], antiShare: true } },
    ])
    expect(mod.getSnapshot().wizard.step).toBe('done')
    expect(mod.getSnapshot().routers[0].hotspotPorts).toEqual(['ether2', 'wlan1'])
    expect(mod.getSnapshot().routers[0].antiShare).toBe(true)
  })

  it('auto-runs 5-check Router Readiness on entering Step 4, supports Run again, Add another, and Go to router', async () => {
    let readinessAttempt = 0
    const harness = createMemoryTransport({
      routers: [routerB],
      checkRouterReadiness: async () => {
        readinessAttempt += 1
        if (readinessAttempt === 1) {
          return {
            status: 'unconfigured',
            ready: false,
            boardModel: 'hAP ax^2',
            routerOsVersion: '7.16.2 (stable)',
            message: 'Hotspot not configured',
            checks: {
              tunnel: { passed: true, detail: 'WireGuard tunnel active' },
              api: {
                passed: true,
                detail: 'Connected to hAP ax^2 (RouterOS 7.16.2 (stable))',
                boardModel: 'hAP ax^2',
                routerOsVersion: '7.16.2 (stable)',
              },
              hotspot: { passed: false, detail: 'Hotspot server missing' },
              redirect: { passed: false, detail: 'Walled garden missing' },
              loginPage: { passed: false, detail: 'login.html missing' },
            },
          }
        }
        if (readinessAttempt === 2) {
          return {
            status: 'unconfigured',
            ready: false,
            boardModel: 'hAP ax^2',
            routerOsVersion: '7.16.2 (stable)',
            message: 'login.html mismatch',
            checks: {
              tunnel: { passed: true, detail: 'WireGuard tunnel active' },
              api: {
                passed: true,
                detail: 'Connected to hAP ax^2 (RouterOS 7.16.2 (stable))',
                boardModel: 'hAP ax^2',
                routerOsVersion: '7.16.2 (stable)',
              },
              hotspot: { passed: true, detail: 'majal-hotspot active' },
              redirect: { passed: true, detail: 'Walled garden allows portal' },
              loginPage: { passed: false, detail: 'login.html mismatch' },
            },
          }
        }
        return {
          status: 'online',
          ready: true,
          boardModel: 'hAP ax^2',
          routerOsVersion: '7.16.2 (stable)',
          message: 'All 5 router readiness checks passed',
          checks: {
            tunnel: { passed: true, detail: 'WireGuard tunnel active' },
            api: {
              passed: true,
              detail: 'Connected to hAP ax^2 (RouterOS 7.16.2 (stable))',
              boardModel: 'hAP ax^2',
              routerOsVersion: '7.16.2 (stable)',
            },
            hotspot: { passed: true, detail: 'majal-hotspot active' },
            redirect: { passed: true, detail: 'Walled garden allows portal' },
            loginPage: { passed: true, detail: 'login.html matches' },
          },
        }
      },
    })

    const fakeClock = createFakeClock()
    const mod = createTestModule(harness.transport, { clock: fakeClock.clock })
    await mod.loadRouters()
    await mod.openProvisioning(routerB)

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve()
      }
    }

    fakeClock.runLatestTimer()
    await flushMicrotasks()
    expect(mod.continueWizard()).toBe(true)
    await flushMicrotasks()

    mod.toggleHotspotPort('ether2')
    await mod.submitHotspotConfiguration()
    await flushMicrotasks()

    expect(mod.getSnapshot().wizard.step).toBe('done')
    expect(mod.getSnapshot().wizard.readiness.status).toBe('done')
    expect(mod.getSnapshot().wizard.readiness.result?.status).toBe('unconfigured')
    expect(mod.getSnapshot().wizard.readiness.result?.checks?.loginPage.passed).toBe(false)

    await mod.runWizardReadiness()
    expect(mod.getSnapshot().wizard.readiness.result?.status).toBe('online')
    expect(mod.getSnapshot().wizard.readiness.result?.ready).toBe(true)
    expect(mod.getSnapshot().wizard.readiness.result?.boardModel).toBe('hAP ax^2')

    const goResult = await mod.goToRouter()
    expect(goResult.ok).toBe(true)
    expect(mod.getSnapshot().wizard.open).toBe(false)
    expect(mod.getSnapshot().highlightedRouterId).toBe('router-2')

    await mod.openProvisioning(routerB)
    fakeClock.runLatestTimer()
    await flushMicrotasks()
    mod.continueWizard()
    await flushMicrotasks()
    mod.toggleHotspotPort('ether2')
    await mod.submitHotspotConfiguration()
    await flushMicrotasks()

    mod.addAnotherRouter()
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.step).toBe('identify')
    expect(mod.getSnapshot().wizard.router).toBeNull()
    expect(mod.getSnapshot().wizard.readiness.status).toBe('idle')
  })

  it('derives captive portal URLs from portalBaseUrl or window.location.origin and manages portalQrRouter and copyPortalUrl timers', async () => {
    const harness = createMemoryTransport({ routers: [routerA, routerB] })
    const fakeClock = createFakeClock()
    const fakeClipboard = createFakeClipboard()
    const mod = createRouterFleetModule({
      transport: harness.transport,
      clipboard: fakeClipboard.clipboard,
      clock: fakeClock.clock,
      portalBaseUrl: 'wifi.majal.example.com/',
    })

    expect(mod.getPortalUrl('router-1')).toBe('https://wifi.majal.example.com/?routerId=router-1')

    const httpsMod = createRouterFleetModule({
      transport: harness.transport,
      clipboard: fakeClipboard.clipboard,
      clock: fakeClock.clock,
      portalBaseUrl: 'https://portal.majal.test/',
    })
    expect(httpsMod.getPortalUrl('router 2')).toBe('https://portal.majal.test/?routerId=router%202')

    const originMod = createTestModule(harness.transport, {
      clipboard: fakeClipboard.clipboard,
      clock: fakeClock.clock,
    })
    const expectedOrigin =
      typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : ''
    expect(originMod.getPortalUrl('router-1')).toBe(`${expectedOrigin}/?routerId=router-1`)

    const routerWithPortalUrl: Router = {
      ...routerA,
      id: 'router-env',
      portalUrl: 'https://backend-portal.majal.test/?routerId=router-env',
    }
    const portalOverrideHarness = createMemoryTransport({
      routers: [routerWithPortalUrl],
    })
    const portalOverrideMod = createRouterFleetModule({
      transport: portalOverrideHarness.transport,
      clipboard: fakeClipboard.clipboard,
      clock: fakeClock.clock,
      portalBaseUrl: 'https://fallback.majal.test',
    })
    await portalOverrideMod.loadRouters()
    expect(portalOverrideMod.getPortalUrl(routerWithPortalUrl)).toBe(
      'https://backend-portal.majal.test/?routerId=router-env'
    )
    expect(portalOverrideMod.getPortalUrl('router-env')).toBe(
      'https://backend-portal.majal.test/?routerId=router-env'
    )
    expect(portalOverrideMod.getPortalUrl({ id: 'router-no-url' })).toBe(
      'https://fallback.majal.test/?routerId=router-no-url'
    )

    expect(mod.getSnapshot().portalQrRouter).toBeNull()
    expect(mod.getSnapshot().portalCopiedSource).toBeNull()

    mod.openPortalQr(routerA)
    expect(mod.getSnapshot().portalQrRouter).toEqual({
      id: 'router-1',
      name: 'Nairobi Main',
      location: 'HQ Server Room',
    })

    const fleetCopy = await mod.copyPortalUrl('https://wifi.majal.example.com/?routerId=router-1', 'fleet')
    expect(fleetCopy).toEqual({
      ok: true,
      url: 'https://wifi.majal.example.com/?routerId=router-1',
      source: 'fleet',
    })
    expect(fakeClipboard.writes).toEqual(['https://wifi.majal.example.com/?routerId=router-1'])
    expect(mod.getSnapshot().portalCopiedSource).toBe('fleet')
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([2500])

    await mod.openProvisioning(routerB)
    const wizardCopy = await mod.copyPortalUrl('https://wifi.majal.example.com/?routerId=router-2', 'wizard')
    expect(wizardCopy).toEqual({
      ok: true,
      url: 'https://wifi.majal.example.com/?routerId=router-2',
      source: 'wizard',
    })
    expect(mod.getSnapshot().portalCopiedSource).toBe('wizard')
    expect(fakeClock.getCancelledIds()).toContain(1)
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000, 2500])

    fakeClock.runLatestTimer()
    expect(mod.getSnapshot().portalCopiedSource).toBeNull()

    await mod.copyPortalUrl('https://wifi.majal.example.com/?routerId=router-2', 'fleet')
    expect(mod.getSnapshot().portalCopiedSource).toBe('fleet')
    mod.closePortalQr()
    expect(mod.getSnapshot().portalQrRouter).toBeNull()
    expect(mod.getSnapshot().portalCopiedSource).toBeNull()

    await mod.copyPortalUrl('https://wifi.majal.example.com/?routerId=router-2', 'wizard')
    expect(mod.getSnapshot().portalCopiedSource).toBe('wizard')
    mod.closeProvisioning()
    expect(mod.getSnapshot().portalCopiedSource).toBeNull()

    mod.openPortalQr(routerA)
    await mod.copyPortalUrl('https://wifi.majal.example.com/?routerId=router-1', 'fleet')
    expect(fakeClock.getPendingTimers()).toHaveLength(1)
    mod.dispose()
    expect(fakeClock.getPendingTimers()).toHaveLength(0)

    const failingClipboard = createFakeClipboard(new Error('Clipboard blocked'))
    const failingMod = createRouterFleetModule({
      transport: harness.transport,
      clipboard: failingClipboard.clipboard,
      clock: fakeClock.clock,
      portalBaseUrl: 'wifi.majal.example.com',
    })
    failingMod.openPortalQr(routerA)
    const failedCopy = await failingMod.copyPortalUrl(failingMod.getPortalUrl('router-1'), 'fleet')
    expect(failedCopy).toEqual({
      ok: false,
      url: 'https://wifi.majal.example.com/?routerId=router-1',
      source: 'fleet',
      error: 'Clipboard blocked',
    })
    expect(failingMod.getSnapshot().portalCopiedSource).toBeNull()
  })

  it('derives unconfigured lifecycle state from provisioningStatus, router fields, and readiness checks', async () => {
    const unconfiguredByStatus: Router = {
      ...routerB,
      id: 'router-u1',
      provisioningStatus: 'unconfigured',
      tunnelConnected: true,
      configuredAt: null,
    }
    const unconfiguredByFields: Router = {
      ...routerB,
      id: 'router-u2',
      provisioningStatus: undefined,
      isActive: true,
      tunnelConnected: true,
      configuredAt: null,
    }
    const onlineByFields: Router = {
      ...routerA,
      id: 'router-o1',
      provisioningStatus: undefined,
      isActive: true,
      tunnelConnected: true,
      configuredAt: '2026-12-05T10:00:00.000Z',
    }
    const offlineByFields: Router = {
      ...routerA,
      id: 'router-off1',
      provisioningStatus: undefined,
      isActive: true,
      tunnelConnected: false,
      lastHandshakeAt: '2026-12-05T09:00:00.000Z',
    }
    const pendingByFields: Router = {
      ...routerB,
      id: 'router-p1',
      provisioningStatus: undefined,
      isActive: true,
      tunnelConnected: false,
      lastHandshakeAt: null,
    }

    const harness = createMemoryTransport({
      routers: [
        unconfiguredByStatus,
        unconfiguredByFields,
        onlineByFields,
        offlineByFields,
        pendingByFields,
      ],
      checkRouterReadiness: async () => ({
        status: 'unconfigured',
        ready: false,
        message: 'Hotspot not configured',
      }),
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    expect(mod.getSnapshot().rows.map((r) => r.unifiedStatus)).toEqual([
      'unconfigured',
      'unconfigured',
      'online',
      'offline',
      'pending',
    ])

    await mod.checkRouterReadiness('router-o1')
    expect(mod.getSnapshot().rows[2].unifiedStatus).toBe('unconfigured')
  })

  it('resumes setup at Step 2 for pending routers and at Step 3 for unconfigured routers', async () => {
    const unconfiguredRouter: Router = {
      ...routerB,
      id: 'router-unconf',
      name: 'Kisumu Edge',
      location: 'Kisumu',
      provisioningStatus: 'unconfigured',
      tunnelConnected: true,
      hotspotPorts: ['ether2'],
      antiShare: true,
      configuredAt: null,
    }
    const harness = createMemoryTransport({
      routers: [routerB, unconfiguredRouter],
    })
    const fakeClock = createFakeClock()
    const mod = createTestModule(harness.transport, { clock: fakeClock.clock })
    await mod.loadRouters()

    const pendingResume = await mod.resumeSetup(routerB)
    expect(pendingResume.ok).toBe(true)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.mode).toBe('resume')
    expect(mod.getSnapshot().wizard.step).toBe('provision')
    expect(mod.getSnapshot().wizard.router?.id).toBe('router-2')
    expect(harness.provisionCalls).toEqual(['router-2'])
    expect(fakeClock.getPendingTimers().map((t) => t.ms)).toEqual([3000])

    mod.closeProvisioning()
    expect(fakeClock.getPendingTimers()).toEqual([])

    const unconfiguredResume = await mod.resumeSetup(unconfiguredRouter)
    expect(unconfiguredResume.ok).toBe(true)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.mode).toBe('resume')
    expect(mod.getSnapshot().wizard.step).toBe('configure')
    expect(mod.getSnapshot().wizard.router?.id).toBe('router-unconf')
    expect(harness.provisionCalls).toEqual(['router-2'])
    expect(harness.interfaceCalls).toEqual(['router-unconf'])
    expect(mod.getSnapshot().wizard.configure.selectedPorts).toEqual(['ether2'])
    expect(mod.getSnapshot().wizard.configure.antiShare).toBe(true)
    expect(mod.getSnapshot().wizard.configure.interfaces).toHaveLength(3)
    expect(fakeClock.getPendingTimers()).toEqual([])
  })

  it('reconfigures a configured router directly at Step 3 pre-filled with saved ports and antiShare', async () => {
    const configuredRouter: Router = {
      ...routerA,
      id: 'router-cfg',
      name: 'Eldoret Hub',
      location: 'Eldoret',
      provisioningStatus: 'online',
      hotspotPorts: ['ether2', 'ether1'],
      antiShare: true,
      configuredAt: '2026-12-01T10:00:00.000Z',
    }
    const harness = createMemoryTransport({
      routers: [configuredRouter],
      getRouterInterfaces: async () => [
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge-majal-hotspot' },
        { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: null },
      ],
    })
    const fakeClock = createFakeClock()
    const mod = createTestModule(harness.transport, { clock: fakeClock.clock })
    await mod.loadRouters()

    const reconfigResult = await mod.reconfigureRouter(configuredRouter)
    expect(reconfigResult.ok).toBe(true)
    expect(mod.getSnapshot().wizard.open).toBe(true)
    expect(mod.getSnapshot().wizard.mode).toBe('reconfigure')
    expect(mod.getSnapshot().wizard.step).toBe('configure')
    expect(mod.getSnapshot().wizard.router).toEqual({
      id: 'router-cfg',
      name: 'Eldoret Hub',
      location: 'Eldoret',
    })
    expect(harness.interfaceCalls).toEqual(['router-cfg'])
    expect(harness.provisionCalls).toEqual([])
    expect(mod.getSnapshot().wizard.configure.selectedPorts).toEqual(['ether2'])
    expect(mod.getSnapshot().wizard.configure.antiShare).toBe(true)
    expect(fakeClock.getPendingTimers()).toEqual([])

    mod.toggleHotspotPort('wlan1')
    mod.setWizardAntiShare(false)
    const submitResult = await mod.submitHotspotConfiguration()
    expect(submitResult.ok).toBe(true)
    expect(harness.configureCalls).toEqual([
      { id: 'router-cfg', payload: { ports: ['ether2', 'wlan1'], antiShare: false } },
    ])
    expect(mod.getSnapshot().wizard.step).toBe('done')
    expect(mod.getSnapshot().routers[0].hotspotPorts).toEqual(['ether2', 'wlan1'])
    expect(mod.getSnapshot().routers[0].antiShare).toBe(false)
  })

  it('clears stale fleet diagnostics immediately when configureHotspot succeeds before Step 4 early close', async () => {
    const unconfiguredRouter: Router = {
      ...routerB,
      id: 'router-2',
      provisioningStatus: 'unconfigured',
      tunnelConnected: true,
      configuredAt: null,
    }
    let resolveStep4Readiness!: (res: RouterReadinessResult) => void
    let readinessCalls = 0
    const harness = createMemoryTransport({
      routers: [unconfiguredRouter],
      checkRouterReadiness: () => {
        readinessCalls += 1
        if (readinessCalls === 1) {
          return Promise.resolve({
            status: 'unconfigured',
            ready: false,
            message: 'Hotspot not configured yet',
          })
        }
        return new Promise((resolve) => {
          resolveStep4Readiness = resolve
        })
      },
    })
    const mod = createTestModule(harness.transport)
    await mod.loadRouters()

    await mod.checkRouterReadiness('router-2')
    expect(mod.getSnapshot().diagnostics['router-2']).toEqual({
      status: 'unconfigured',
      ready: false,
      message: 'Hotspot not configured yet',
    })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('unconfigured')

    await mod.resumeSetup(unconfiguredRouter)
    mod.toggleHotspotPort('ether2')
    await mod.submitHotspotConfiguration()

    expect(mod.getSnapshot().diagnostics['router-2']).toBeUndefined()
    expect(mod.getSnapshot().rows[0].diagnostic).toEqual({ status: 'idle' })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('online')

    mod.closeProvisioning()
    resolveStep4Readiness({ status: 'online', ready: true, message: 'All 5 checks passed' })
    await Promise.resolve()

    expect(mod.getSnapshot().diagnostics['router-2']).toBeUndefined()
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('online')
  })
})
