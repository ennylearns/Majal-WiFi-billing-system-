import { describe, expect, it } from 'vitest'
import { createCaptivePortalModule } from './captivePortalModule'
import type {
  CaptivePortalClock,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalTransport,
  PortalNotice,
} from './types'
import type { Plan, PublicRouter } from '../../types'

const routerA: PublicRouter = {
  id: 'router-1',
  name: 'Westlands Hub #02',
  location: 'Westlands Mall',
}

const routerB: PublicRouter = {
  id: 'router-2',
  name: 'Kilimani Center',
  location: 'Kilimani',
}

const planA: Plan = {
  id: 'plan-1',
  name: '1 Hour Pass',
  price: 50,
  duration: 1,
  speedLimit: '15 Mbps',
  dataLimit: 'Unlimited',
  routerId: 'router-1',
  router: routerA,
  isActive: true,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}

const planB: Plan = {
  id: 'plan-2',
  name: '24 Hours Unlimited',
  price: 150,
  duration: 24,
  speedLimit: '25 Mbps',
  dataLimit: 'Unlimited',
  routerId: 'router-2',
  router: routerB,
  isActive: true,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}

function createHarness(overrides?: {
  routers?: PublicRouter[]
  plans?: Plan[]
  getRouters?: () => Promise<PublicRouter[]>
  getPlans?: () => Promise<Plan[]>
}) {
  let routerCalls = 0
  let planCalls = 0
  const routerSelections: string[] = []
  const redirects: string[] = []
  const notices: PortalNotice[] = []

  const transport: CaptivePortalTransport = {
    async getRouters() {
      routerCalls += 1
      if (overrides?.getRouters) {
        return overrides.getRouters()
      }
      return overrides?.routers ?? [routerA, routerB]
    },
    async getPlans() {
      planCalls += 1
      if (overrides?.getPlans) {
        return overrides.getPlans()
      }
      return overrides?.plans ?? [planA, planB]
    },
  }

  const navigation: CaptivePortalNavigation = {
    setRouterId(routerId) {
      routerSelections.push(routerId)
    },
    redirectTo(url) {
      redirects.push(url)
    },
  }

  const clock: CaptivePortalClock = {
    now: () => 1_700_000_000_000,
    setTimeout: () => () => {},
    setInterval: () => () => {},
  }

  const notifier: CaptivePortalNotifier = (notice) => {
    notices.push(notice)
  }

  const portal = createCaptivePortalModule({
    transport,
    navigation,
    clock,
    notifier,
  })

  return {
    portal,
    notices,
    routerSelections,
    redirects,
    getCallCounts: () => ({ routerCalls, planCalls }),
  }
}

describe('captivePortalModule', () => {
  it('loads routers and plans once and matches routerId or router case-insensitively by id, name, or location', async () => {
    const { portal, getCallCounts } = createHarness()

    await portal.syncQuery({ router: 'WESTLANDS MALL' })

    const snap = portal.getSnapshot()
    expect(snap.loadingData).toBe(false)
    expect(snap.routers).toEqual([routerA, routerB])
    expect(snap.selectedRouter).toEqual(routerA)
    expect(snap.displayedPlans).toEqual([planA])
    expect(snap.isChangingLocation).toBe(false)
    expect(snap.unrecognizedRouterParam).toBeNull()

    await portal.syncQuery({ routerId: 'KILIMANI CENTER' })
    expect(portal.getSnapshot().selectedRouter).toEqual(routerB)
    expect(portal.getSnapshot().displayedPlans).toEqual([planB])

    await portal.syncQuery({ routerId: 'ROUTER-1' })
    expect(portal.getSnapshot().selectedRouter).toEqual(routerA)
    expect(getCallCounts()).toEqual({ routerCalls: 1, planCalls: 1 })
  })

  it('derives unique PublicRouter entries from plans when getRouters returns empty', async () => {
    const secondPlanForA: Plan = {
      ...planA,
      id: 'plan-1b',
      name: '3 Hours Pass',
      price: 90,
      duration: 3,
    }
    const { portal } = createHarness({
      routers: [],
      plans: [planA, secondPlanForA, planB],
    })

    await portal.syncQuery({ routerId: 'router-1' })

    const snap = portal.getSnapshot()
    expect(snap.routers).toEqual([routerA, routerB])
    expect(snap.selectedRouter).toEqual(routerA)
    expect(snap.displayedPlans).toEqual([planA, secondPlanForA])
  })

  it('opens picker and surfaces trimmed unrecognizedRouterParam when router query does not match', async () => {
    const { portal } = createHarness()

    await portal.syncQuery({ router: '  unknown-hub  ' })

    const snap = portal.getSnapshot()
    expect(snap.selectedRouter).toBeNull()
    expect(snap.displayedPlans).toEqual([])
    expect(snap.isChangingLocation).toBe(true)
    expect(snap.unrecognizedRouterParam).toBe('unknown-hub')
  })

  it('opens picker with null unrecognizedRouterParam when router query is missing', async () => {
    const { portal } = createHarness()

    await portal.syncQuery({})

    const snap = portal.getSnapshot()
    expect(snap.selectedRouter).toBeNull()
    expect(snap.displayedPlans).toEqual([])
    expect(snap.isChangingLocation).toBe(true)
    expect(snap.unrecognizedRouterParam).toBeNull()
  })

  it('updates selectedRouter, clears unrecognizedRouterParam, closes picker, and notifies navigation on selectRouter', async () => {
    const { portal, routerSelections } = createHarness()

    await portal.syncQuery({ router: 'missing-hub' })
    expect(portal.getSnapshot().isChangingLocation).toBe(true)

    portal.selectRouter('router-2')

    const snap = portal.getSnapshot()
    expect(snap.selectedRouter).toEqual(routerB)
    expect(snap.displayedPlans).toEqual([planB])
    expect(snap.unrecognizedRouterParam).toBeNull()
    expect(snap.isChangingLocation).toBe(false)
    expect(routerSelections).toEqual(['router-2'])
  })

  it('maintains referential snapshot stability across no-op calls and emits only on state changes', async () => {
    const { portal } = createHarness()
    let notifications = 0
    const unsubscribe = portal.subscribe(() => {
      notifications += 1
    })

    await portal.syncQuery({ routerId: 'router-1' })
    const snap1 = portal.getSnapshot()
    expect(portal.getSnapshot()).toBe(snap1)

    const countAfterLoad = notifications
    await portal.syncQuery({ routerId: 'router-1' })
    expect(portal.getSnapshot()).toBe(snap1)
    expect(notifications).toBe(countAfterLoad)

    portal.setChangingLocation(false)
    expect(portal.getSnapshot()).toBe(snap1)
    expect(notifications).toBe(countAfterLoad)

    portal.selectRouter('non-existent')
    expect(portal.getSnapshot()).toBe(snap1)
    expect(notifications).toBe(countAfterLoad)

    portal.selectPlan(null)
    expect(portal.getSnapshot()).toBe(snap1)
    expect(notifications).toBe(countAfterLoad)

    portal.setChangingLocation(true)
    const snap2 = portal.getSnapshot()
    expect(snap2).not.toBe(snap1)
    expect(snap2.isChangingLocation).toBe(true)

    portal.selectPlan(planA)
    const snap3 = portal.getSnapshot()
    expect(snap3.selectedPlan).toEqual(planA)

    unsubscribe()
    portal.selectPlan(null)
    expect(notifications).toBe(countAfterLoad + 2)
  })

  it('emits error notice and stops loading when transport throws', async () => {
    const { portal, notices } = createHarness({
      getPlans: async () => {
        throw new Error('Network unreachable')
      },
    })

    await portal.syncQuery({ routerId: 'router-1' })

    expect(portal.getSnapshot().loadingData).toBe(false)
    expect(notices).toEqual([{ level: 'error', message: 'Network unreachable' }])
  })

  it('stops updating state and notifying after dispose', async () => {
    const { portal } = createHarness()
    let notifications = 0
    portal.subscribe(() => {
      notifications += 1
    })

    await portal.syncQuery({ routerId: 'router-1' })
    const beforeDispose = portal.getSnapshot()
    const countBefore = notifications

    portal.dispose()
    portal.setChangingLocation(true)
    portal.selectPlan(planA)
    await portal.syncQuery({ routerId: 'router-2' })

    expect(portal.getSnapshot()).toBe(beforeDispose)
    expect(notifications).toBe(countBefore)
  })
})
