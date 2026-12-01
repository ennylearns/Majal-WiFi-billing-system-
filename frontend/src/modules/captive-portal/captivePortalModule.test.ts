import { describe, expect, it } from 'vitest'
import { createCaptivePortalModule } from './captivePortalModule'
import type {
  CaptivePortalClock,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalTransport,
  ConnectResult,
  PortalNotice,
  TrialStartOutcome,
} from './types'
import type { Plan, PublicRouter, StartTrialRequest, TrialStatus } from '../../types'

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

function createFakeClock(initialNow = 1_700_000_000_000) {
  let currentTime = initialNow
  let nextId = 1
  const intervals = new Map<number, { callback: () => void; ms: number; nextRun: number }>()
  const timeouts = new Map<number, { callback: () => void; runAt: number }>()

  const clock: CaptivePortalClock = {
    now: () => currentTime,
    setTimeout(callback, ms) {
      const id = nextId++
      timeouts.set(id, { callback, runAt: currentTime + ms })
      return () => {
        timeouts.delete(id)
      }
    },
    setInterval(callback, ms) {
      const id = nextId++
      intervals.set(id, { callback, ms, nextRun: currentTime + ms })
      return () => {
        intervals.delete(id)
      }
    },
  }

  function advanceBy(ms: number) {
    const target = currentTime + ms
    while (true) {
      let earliestTime = Infinity
      let earliestType: 'timeout' | 'interval' | null = null
      let earliestId = -1

      for (const [id, entry] of timeouts.entries()) {
        if (entry.runAt <= target && entry.runAt < earliestTime) {
          earliestTime = entry.runAt
          earliestType = 'timeout'
          earliestId = id
        }
      }

      for (const [id, entry] of intervals.entries()) {
        if (entry.nextRun <= target && entry.nextRun < earliestTime) {
          earliestTime = entry.nextRun
          earliestType = 'interval'
          earliestId = id
        }
      }

      if (earliestType === null) {
        currentTime = target
        break
      }

      currentTime = earliestTime
      if (earliestType === 'timeout') {
        const entry = timeouts.get(earliestId)
        timeouts.delete(earliestId)
        entry?.callback()
      } else {
        const entry = intervals.get(earliestId)
        if (entry) {
          entry.nextRun += entry.ms
          entry.callback()
        }
      }
    }
  }

  return {
    clock,
    advanceBy,
    activeIntervalCount: () => intervals.size,
  }
}

function createHarness(overrides?: {
  routers?: PublicRouter[]
  plans?: Plan[]
  getRouters?: () => Promise<PublicRouter[]>
  getPlans?: () => Promise<Plan[]>
  getTrialStatus?: (macAddress: string) => Promise<TrialStatus>
  startTrial?: (request: StartTrialRequest) => Promise<TrialStartOutcome>
  connect?: (sessionToken: string) => Promise<ConnectResult>
  initialNow?: number
}) {
  let routerCalls = 0
  let planCalls = 0
  const trialStatusCalls: string[] = []
  const startTrialCalls: StartTrialRequest[] = []
  const connectCalls: string[] = []
  const routerSelections: string[] = []
  const redirects: string[] = []
  const notices: PortalNotice[] = []
  const fakeClock = createFakeClock(overrides?.initialNow)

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
    async getTrialStatus(macAddress) {
      trialStatusCalls.push(macAddress)
      if (overrides?.getTrialStatus) {
        return overrides.getTrialStatus(macAddress)
      }
      return { status: 'ELIGIBLE', isEligible: true, inCooldown: false }
    },
    async startTrial(request) {
      startTrialCalls.push(request)
      if (overrides?.startTrial) {
        return overrides.startTrial(request)
      }
      return {
        kind: 'started',
        session: {
          id: 'trial-1',
          sessionToken: 'tok-trial-1',
          startTime: new Date(fakeClock.clock.now()).toISOString(),
          endTime: new Date(fakeClock.clock.now() + 600_000).toISOString(),
          durationMinutes: 10,
        },
      }
    },
    async connect(sessionToken) {
      connectCalls.push(sessionToken)
      if (overrides?.connect) {
        return overrides.connect(sessionToken)
      }
      return {
        planName: '10-Minute Free Trial',
        endTime: new Date(fakeClock.clock.now() + 600_000).toISOString(),
      }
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

  const notifier: CaptivePortalNotifier = (notice) => {
    notices.push(notice)
  }

  const portal = createCaptivePortalModule({
    transport,
    navigation,
    clock: fakeClock.clock,
    notifier,
  })

  return {
    portal,
    notices,
    routerSelections,
    redirects,
    trialStatusCalls,
    startTrialCalls,
    connectCalls,
    fakeClock,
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

  it('hydrates trial status when mac changes in syncQuery and deduplicates repeated mac', async () => {
    const endTime = new Date(1_700_000_000_000 + 300_000).toISOString()
    const { portal, trialStatusCalls } = createHarness({
      getTrialStatus: async (mac) => {
        if (mac === 'AA:BB:CC:DD:EE:01') {
          return {
            status: 'ACTIVE',
            isEligible: false,
            inCooldown: false,
            session: {
              id: 't-1',
              sessionToken: 'tok-1',
              startTime: new Date(1_700_000_000_000 - 300_000).toISOString(),
              endTime,
              routerId: 'router-1',
            },
          }
        }
        if (mac === 'AA:BB:CC:DD:EE:02') {
          return {
            status: 'COOLDOWN',
            isEligible: false,
            inCooldown: true,
            remainingHours: 12,
            remainingMinutes: 15,
            remainingSeconds: 44100,
          }
        }
        return { status: 'ELIGIBLE', isEligible: true, inCooldown: false }
      },
    })

    await portal.syncQuery({ routerId: 'router-1', mac: 'AA:BB:CC:DD:EE:01' })
    expect(trialStatusCalls).toEqual(['AA:BB:CC:DD:EE:01'])
    expect(portal.getSnapshot().trialStatus?.status).toBe('ACTIVE')
    expect(portal.getSnapshot().session).toEqual({
      kind: 'trial',
      status: 'ACTIVE',
      planName: '10-Minute Free Trial',
      endTime,
    })
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false)

    await portal.syncQuery({ routerId: 'router-2', macAddress: 'AA:BB:CC:DD:EE:01' })
    expect(trialStatusCalls).toEqual(['AA:BB:CC:DD:EE:01'])

    await portal.syncQuery({ routerId: 'router-1', macAddress: 'AA:BB:CC:DD:EE:02' })
    expect(trialStatusCalls).toEqual(['AA:BB:CC:DD:EE:01', 'AA:BB:CC:DD:EE:02'])
    expect(portal.getSnapshot().trialStatus?.status).toBe('COOLDOWN')
    expect(portal.getSnapshot().session).toBeNull()
    expect(portal.getSnapshot().trialExpiredBanner).toBe(true)

    await portal.syncQuery({ routerId: 'router-1', mac: 'AA:BB:CC:DD:EE:03' })
    expect(portal.getSnapshot().trialStatus?.status).toBe('ELIGIBLE')
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false)
  })

  it('rejects startTrial immediately with error notice when router or mac is missing', async () => {
    const { portal, notices, startTrialCalls } = createHarness()

    await portal.syncQuery({ mac: '00:11:22:33:44:55' })
    await portal.startTrial()
    expect(startTrialCalls).toHaveLength(0)
    expect(notices).toEqual([
      { level: 'error', message: 'Please select your hotspot location first' },
    ])

    portal.selectRouter('router-1')
    await portal.syncQuery({ routerId: 'router-1' })
    await portal.startTrial()
    expect(startTrialCalls).toHaveLength(0)
    expect(notices).toEqual([
      { level: 'error', message: 'Please select your hotspot location first' },
      { level: 'error', message: 'Device MAC address not detected from hotspot redirect' },
    ])
  })

  it('activates free trial on startTrial success even if best-effort connect fails', async () => {
    const { portal, notices, startTrialCalls, connectCalls } = createHarness({
      connect: async () => {
        throw new Error('Transient connect timeout')
      },
    })

    await portal.syncQuery({
      routerId: 'router-1',
      mac: '00:11:22:33:44:55',
      ip: '192.168.88.50',
    })
    await portal.startTrial()

    expect(startTrialCalls).toEqual([
      {
        routerId: 'router-1',
        macAddress: '00:11:22:33:44:55',
        ipAddress: '192.168.88.50',
      },
    ])
    expect(connectCalls).toEqual(['tok-trial-1'])

    const snap = portal.getSnapshot()
    expect(snap.trialLoading).toBe(false)
    expect(snap.trialStatus?.status).toBe('ACTIVE')
    expect(snap.session).toEqual({
      kind: 'trial',
      status: 'ACTIVE',
      planName: '10-Minute Free Trial',
      endTime: new Date(1_700_000_000_000 + 600_000).toISOString(),
    })
    expect(snap.checkout).toEqual({ phase: 'completed' })
    expect(snap.trialExpiredBanner).toBe(false)
    expect(notices).toEqual([{ level: 'success', message: '10-minute free trial activated!' }])

    portal.dismissPayment()
    expect(portal.getSnapshot().checkout).toEqual({ phase: 'idle' })
  })

  it('transitions trialStatus to COOLDOWN and emits error notice on startTrial cooldown outcome', async () => {
    const { portal, notices } = createHarness({
      startTrial: async () => ({
        kind: 'cooldown',
        remainingHours: 5,
        remainingMinutes: 20,
        remainingSeconds: 19200,
        cooldownEndsAt: '2026-01-02T00:00:00.000Z',
        message: 'Free trial in cooldown. Next trial available in 5h 20m.',
      }),
    })

    await portal.syncQuery({ routerId: 'router-1', mac: '00:11:22:33:44:55' })
    await portal.startTrial()

    const snap = portal.getSnapshot()
    expect(snap.trialLoading).toBe(false)
    expect(snap.session).toBeNull()
    expect(snap.checkout).toEqual({ phase: 'idle' })
    expect(snap.trialStatus).toEqual({
      status: 'COOLDOWN',
      isEligible: false,
      inCooldown: true,
      remainingHours: 5,
      remainingMinutes: 20,
      remainingSeconds: 19200,
      cooldownEndsAt: '2026-01-02T00:00:00.000Z',
    })
    expect(notices).toEqual([
      { level: 'error', message: 'Free trial in cooldown. Next trial available in 5h 20m.' },
    ])
  })

  it('drives 1s MM:SS countdown, sets isWarning at <= 120s, and fires single-fire expiry at 0', async () => {
    const startNow = 1_700_000_000_000
    const trialEnd = new Date(startNow + 122_000).toISOString()
    const { portal, fakeClock } = createHarness({
      initialNow: startNow,
      startTrial: async () => ({
        kind: 'started',
        session: {
          id: 'trial-1',
          sessionToken: 'tok-trial-1',
          startTime: new Date(startNow).toISOString(),
          endTime: trialEnd,
          durationMinutes: 10,
        },
      }),
      connect: async () => ({
        planName: '10-Minute Free Trial',
        endTime: trialEnd,
      }),
    })

    await portal.syncQuery({ routerId: 'router-1', mac: '00:11:22:33:44:55' })
    await portal.startTrial()

    expect(fakeClock.activeIntervalCount()).toBe(1)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '02:02',
      remainingSeconds: 122,
      isExpired: false,
      isWarning: false,
    })

    fakeClock.advanceBy(1000)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '02:01',
      remainingSeconds: 121,
      isExpired: false,
      isWarning: false,
    })

    fakeClock.advanceBy(1000)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '02:00',
      remainingSeconds: 120,
      isExpired: false,
      isWarning: true,
    })

    fakeClock.advanceBy(119_000)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '00:01',
      remainingSeconds: 1,
      isExpired: false,
      isWarning: true,
    })
    expect(portal.getSnapshot().session?.kind).toBe('trial')

    let updatesAfterExpiry = 0
    const unsubscribe = portal.subscribe(() => {
      updatesAfterExpiry += 1
    })

    fakeClock.advanceBy(1000)
    expect(updatesAfterExpiry).toBe(1)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '00:00',
      remainingSeconds: 0,
      isExpired: true,
      isWarning: false,
    })
    expect(portal.getSnapshot().session).toBeNull()
    expect(portal.getSnapshot().trialExpiredBanner).toBe(true)
    expect(fakeClock.activeIntervalCount()).toBe(0)

    fakeClock.advanceBy(5000)
    expect(updatesAfterExpiry).toBe(1)
    unsubscribe()
  })

  it('clears trial state when paid session activates and never disconnects paid session on trial expiry', async () => {
    const startNow = 1_700_000_000_000
    const paidEnd = new Date(startNow + 3_600_000).toISOString()
    const { portal, fakeClock } = createHarness({ initialNow: startNow })

    await portal.syncQuery({ routerId: 'router-1', mac: '00:11:22:33:44:55' })
    await portal.startTrial()
    expect(fakeClock.activeIntervalCount()).toBe(1)

    portal.activatePaidSession('1 Hour Pass', paidEnd)

    expect(fakeClock.activeIntervalCount()).toBe(0)
    expect(portal.getSnapshot().trialStatus).toBeNull()
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false)
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: '',
      remainingSeconds: 0,
      isExpired: false,
      isWarning: false,
    })
    expect(portal.getSnapshot().session).toEqual({
      kind: 'paid',
      status: 'ACTIVE',
      planName: '1 Hour Pass',
      endTime: paidEnd,
    })

    fakeClock.advanceBy(700_000)
    expect(portal.getSnapshot().session).toEqual({
      kind: 'paid',
      status: 'ACTIVE',
      planName: '1 Hour Pass',
      endTime: paidEnd,
    })
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false)
  })

  it('cancels active trial countdown interval cleanly on dispose', async () => {
    const { portal, fakeClock } = createHarness()

    await portal.syncQuery({ routerId: 'router-1', mac: '00:11:22:33:44:55' })
    await portal.startTrial()
    expect(fakeClock.activeIntervalCount()).toBe(1)

    let notifications = 0
    portal.subscribe(() => {
      notifications += 1
    })

    portal.dispose()
    expect(fakeClock.activeIntervalCount()).toBe(0)

    fakeClock.advanceBy(10_000)
    expect(notifications).toBe(0)
  })
})
