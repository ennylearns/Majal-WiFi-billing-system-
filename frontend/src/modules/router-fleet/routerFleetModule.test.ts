import { describe, expect, it } from 'vitest'
import { createRouterFleetModule } from './routerFleetModule'
import type {
  DeleteRouterOutcome,
  RouterFleetTransport,
  TunnelDiagnosticResult,
  UpdateRouterData,
} from './types'
import type { CreateRouterData, Router } from '../../types'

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
  testRouterConnection?: (id: string) => Promise<TunnelDiagnosticResult>
}) {
  let storedRouters = [...(overrides?.routers ?? [routerA, routerB])]
  const createCalls: CreateRouterData[] = []
  const updateCalls: Array<{ id: string; data: UpdateRouterData }> = []
  const deleteCalls: string[] = []
  const testCalls: string[] = []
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
    async testRouterConnection(id) {
      testCalls.push(id)
      if (overrides?.testRouterConnection) {
        return overrides.testRouterConnection(id)
      }
      return { status: 'online', message: 'Router online' }
    },
  }

  return {
    transport,
    createCalls,
    updateCalls,
    deleteCalls,
    testCalls,
    getGetCalls: () => getCalls,
    setStoredRouters: (next: Router[]) => {
      storedRouters = next
    },
  }
}

describe('routerFleetModule', () => {
  it('loads the router fleet, handles manual refresh, and surfaces load errors cleanly', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createRouterFleetModule({ transport: harness.transport })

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
    const failingMod = createRouterFleetModule({ transport: failingTransport.transport })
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
    const mod = createRouterFleetModule({ transport: harness.transport })
    await mod.loadRouters()

    mod.openCreateModal()
    expect(mod.getSnapshot().modalOpen).toBe(true)
    expect(mod.getSnapshot().modalMode).toBe('create')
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
    expect(mod.getSnapshot().routers).toHaveLength(2)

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

    mod.openCreateModal()
    mod.toggleAdvancedSettings()
    mod.closeModal()
    expect(mod.getSnapshot().modalOpen).toBe(false)
    expect(mod.getSnapshot().showAdvancedSettings).toBe(false)
  })

  it('edits routers with collapsed advanced settings by default, preserves host/port/username, and omits blank password', async () => {
    const harness = createMemoryTransport({ routers: [routerA] })
    const mod = createRouterFleetModule({ transport: harness.transport })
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
    const mod = createRouterFleetModule({ transport: harness.transport })
    await mod.loadRouters()

    mod.openCreateModal()
    mod.toggleAdvancedSettings()
    mod.setFormField('name', 'Test')
    mod.setFormField('location', 'Loc')
    mod.setFormField('port', '70000')
    const invalidPort = await mod.submitForm()
    expect(invalidPort).toEqual({
      ok: false,
      mode: 'create',
      error: 'Port must be a valid integer between 1 and 65535',
    })
    expect(harness.createCalls).toHaveLength(0)
    expect(mod.getSnapshot().modalOpen).toBe(true)

    mod.setFormField('port', '8728')
    const createFail = await mod.submitForm()
    expect(createFail).toEqual({
      ok: false,
      mode: 'create',
      error: 'Create failed on server',
    })
    expect(mod.getSnapshot().modalOpen).toBe(true)
    expect(mod.getSnapshot().submitting).toBe(false)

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
    const mod = createRouterFleetModule({ transport: harness.transport })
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
    const mod = createRouterFleetModule({ transport: harness.transport })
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

    let resolveTestA!: (res: TunnelDiagnosticResult) => void
    let resolveTestB!: (res: TunnelDiagnosticResult) => void
    let callIndex = 0
    const harness = createMemoryTransport({
      routers: [routerA, routerB, routerOfflineWithHandshake, routerInactiveFallback],
      testRouterConnection: async (id) => {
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
    const mod = createRouterFleetModule({ transport: harness.transport })
    await mod.loadRouters()

    expect(mod.getSnapshot().rows.map((r) => r.unifiedStatus)).toEqual([
      'online',
      'pending',
      'online',
      'inactive',
    ])

    const promiseA = mod.testRouterConnection('router-1')
    const promiseB = mod.testRouterConnection('router-2')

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

    await expect(mod.testRouterConnection('router-3')).resolves.toEqual({
      status: 'tunnel_offline',
      message: 'WireGuard tunnel offline',
    })
    expect(mod.getSnapshot().rows[2].unifiedStatus).toBe('offline')

    await expect(mod.testRouterConnection('router-1')).resolves.toEqual({
      status: 'unreachable',
      message: 'Router unreachable',
    })
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('unreachable')

    await expect(mod.testRouterConnection('router-4')).resolves.toEqual({
      status: 'unreachable',
      message: 'Socket hang up',
    })
    expect(mod.getSnapshot().rows[3].unifiedStatus).toBe('unreachable')
    expect(mod.getSnapshot().rows[3].diagnostic).toEqual({
      status: 'unreachable',
      message: 'Socket hang up',
    })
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
    let resolveInFlightTest!: (res: TunnelDiagnosticResult) => void
    let testCallCount = 0

    const harness = createMemoryTransport({
      routers: [routerNoHandshake, routerB],
      testRouterConnection: async (id) => {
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

    const mod = createRouterFleetModule({ transport: harness.transport })
    await mod.loadRouters()

    await mod.testRouterConnection('router-1')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('pending')

    await mod.testRouterConnection('router-2')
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
    await mod.testRouterConnection('router-1')
    expect(mod.getSnapshot().rows[0].unifiedStatus).toBe('auth_failed')

    const staleInFlight = mod.testRouterConnection('router-1')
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
})
