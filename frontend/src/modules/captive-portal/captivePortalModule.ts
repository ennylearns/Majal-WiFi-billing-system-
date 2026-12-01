import type { Plan, PublicRouter, TrialStatus } from '../../types'
import type {
  ActiveSession,
  CaptivePortalClock,
  CaptivePortalModule,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalQuery,
  CaptivePortalSnapshot,
  CaptivePortalTransport,
  ConnectResult,
  TrialCountdownState,
} from './types'

export interface CaptivePortalModuleDeps {
  transport: CaptivePortalTransport
  navigation: CaptivePortalNavigation
  clock: CaptivePortalClock
  notifier: CaptivePortalNotifier
}

const TRIAL_PLAN_NAME = '10-Minute Free Trial'
const TRIAL_WARNING_THRESHOLD_SECONDS = 120
const COUNTDOWN_INTERVAL_MS = 1000

const EMPTY_TRIAL_COUNTDOWN: TrialCountdownState = {
  display: '',
  remainingSeconds: 0,
  isExpired: false,
  isWarning: false,
}

function computeRemainingSeconds(endTime: string, nowMs: number): number {
  const endMs = new Date(endTime).getTime()
  if (Number.isNaN(endMs)) {
    return 0
  }
  return Math.max(0, Math.floor((endMs - nowMs) / 1000))
}

function formatCountdownDisplay(remainingSeconds: number): string {
  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = remainingSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function buildCountdownState(remainingSeconds: number): TrialCountdownState {
  return {
    display: formatCountdownDisplay(remainingSeconds),
    remainingSeconds,
    isExpired: remainingSeconds === 0,
    isWarning: remainingSeconds > 0 && remainingSeconds <= TRIAL_WARNING_THRESHOLD_SECONDS,
  }
}

const INITIAL_SNAPSHOT: CaptivePortalSnapshot = {
  routers: [],
  plans: [],
  displayedPlans: [],
  selectedRouter: null,
  selectedPlan: null,
  isChangingLocation: false,
  unrecognizedRouterParam: null,
  loadingData: true,
  session: null,
  checkout: { phase: 'idle' },
  trialStatus: null,
  trialCountdown: EMPTY_TRIAL_COUNTDOWN,
  trialLoading: false,
  trialExpiredBanner: false,
  guestContact: {
    isOpen: false,
    phone: '',
    email: '',
    errors: {},
    pendingPlan: null,
  },
}

function deriveRoutersFromPlans(plans: Plan[]): PublicRouter[] {
  const map = new Map<string, PublicRouter>()
  for (const plan of plans) {
    if (plan.router) {
      map.set(plan.router.id, {
        id: plan.router.id,
        name: plan.router.name,
        location: plan.router.location,
      })
    }
  }
  return Array.from(map.values())
}

function filterPlansForRouter(plans: Plan[], router: PublicRouter | null): Plan[] {
  if (!router) {
    return []
  }
  return plans.filter((p) => p.routerId === router.id || p.router?.id === router.id)
}

function findMatchingRouter(routers: PublicRouter[], rawParam: string): PublicRouter | null {
  const normalized = rawParam.trim().toLowerCase()
  if (!normalized) {
    return null
  }
  return (
    routers.find(
      (r) =>
        r.id.toLowerCase() === normalized ||
        r.name.toLowerCase() === normalized ||
        r.location.toLowerCase() === normalized
    ) ?? null
  )
}

function readOptionalParam(raw: string | null | undefined): string | null {
  if (!raw || raw.trim() === '') {
    return null
  }
  return raw.trim()
}

function readRouterParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.routerId || query.router)
}

export function createCaptivePortalModule(deps: CaptivePortalModuleDeps): CaptivePortalModule {
  let snapshot: CaptivePortalSnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()
  let disposed = false
  let catalogLoaded = false
  let loadPromise: Promise<void> | null = null
  let latestQuery: CaptivePortalQuery = {}
  let lastMatchedRouterParam: string | null | undefined = undefined
  let lastHydratedMac: string | null = null
  let trialHydrationGeneration = 0
  let cancelCountdownTimer: (() => void) | null = null
  let trialExpiryFired = false

  function commit(patch: Partial<CaptivePortalSnapshot>) {
    if (disposed) {
      return
    }
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) {
      listener()
    }
  }

  function stopCountdownTimer() {
    if (cancelCountdownTimer) {
      cancelCountdownTimer()
      cancelCountdownTimer = null
    }
  }

  function handleTrialExpiry() {
    if (disposed || trialExpiryFired) {
      return
    }
    trialExpiryFired = true
    stopCountdownTimer()
    const isPaid = snapshot.session?.kind === 'paid'
    commit({
      trialCountdown: buildCountdownState(0),
      session: snapshot.session?.kind === 'trial' ? null : snapshot.session,
      trialExpiredBanner: isPaid ? snapshot.trialExpiredBanner : true,
    })
  }

  function activateTrialSession(trialStatus: TrialStatus, planName: string, endTime: string, openModal: boolean) {
    stopCountdownTimer()
    trialExpiryFired = false
    const remaining = computeRemainingSeconds(endTime, deps.clock.now())
    if (remaining === 0) {
      trialExpiryFired = true
      commit({
        session: null,
        trialStatus,
        trialCountdown: buildCountdownState(0),
        trialExpiredBanner: true,
        trialLoading: false,
        ...(openModal ? { checkout: { phase: 'completed' as const } } : {}),
      })
      return
    }

    const trialSession: ActiveSession = {
      kind: 'trial',
      status: 'ACTIVE',
      planName,
      endTime,
    }
    commit({
      session: trialSession,
      trialStatus,
      trialCountdown: buildCountdownState(remaining),
      trialExpiredBanner: false,
      trialLoading: false,
      ...(openModal ? { checkout: { phase: 'completed' as const } } : {}),
    })

    cancelCountdownTimer = deps.clock.setInterval(() => {
      if (disposed || snapshot.session?.kind === 'paid') {
        stopCountdownTimer()
        return
      }
      const nextRemaining = computeRemainingSeconds(endTime, deps.clock.now())
      if (nextRemaining === 0) {
        handleTrialExpiry()
        return
      }
      commit({ trialCountdown: buildCountdownState(nextRemaining) })
    }, COUNTDOWN_INTERVAL_MS)
  }

  function applyRouterMatch(routers: PublicRouter[], plans: Plan[], rawParam: string | null) {
    lastMatchedRouterParam = rawParam
    if (rawParam) {
      const match = findMatchingRouter(routers, rawParam)
      if (match) {
        const nextSelectedPlan =
          snapshot.selectedPlan &&
          (snapshot.selectedPlan.routerId === match.id || snapshot.selectedPlan.router?.id === match.id)
            ? snapshot.selectedPlan
            : null
        commit({
          routers,
          plans,
          selectedRouter: match,
          displayedPlans: filterPlansForRouter(plans, match),
          selectedPlan: nextSelectedPlan,
          unrecognizedRouterParam: null,
          isChangingLocation: false,
          loadingData: false,
        })
        return
      }
      commit({
        routers,
        plans,
        selectedRouter: null,
        displayedPlans: [],
        selectedPlan: null,
        unrecognizedRouterParam: rawParam,
        isChangingLocation: true,
        loadingData: false,
      })
      return
    }

    commit({
      routers,
      plans,
      selectedRouter: null,
      displayedPlans: [],
      selectedPlan: null,
      unrecognizedRouterParam: null,
      isChangingLocation: true,
      loadingData: false,
    })
  }

  async function ensureCatalogLoaded() {
    if (catalogLoaded) {
      return
    }
    if (loadPromise) {
      await loadPromise
      return
    }

    commit({ loadingData: true })

    loadPromise = (async () => {
      try {
        const [rawRouters, loadedPlans] = await Promise.all([
          deps.transport.getRouters(),
          deps.transport.getPlans(),
        ])
        if (disposed) {
          return
        }
        const loadedRouters = rawRouters.length > 0 ? rawRouters : deriveRoutersFromPlans(loadedPlans)
        catalogLoaded = true
        applyRouterMatch(loadedRouters, loadedPlans, readRouterParam(latestQuery))
      } catch (error) {
        loadPromise = null
        if (disposed) {
          return
        }
        commit({ loadingData: false })
        const message = error instanceof Error ? error.message : 'Failed to load plans'
        deps.notifier({ level: 'error', message })
      }
    })()

    await loadPromise
  }

  async function hydrateTrialStatus(macAddress: string) {
    if (!deps.transport.getTrialStatus) {
      return
    }
    const generation = ++trialHydrationGeneration
    try {
      const status = await deps.transport.getTrialStatus(macAddress)
      if (disposed || generation !== trialHydrationGeneration) {
        return
      }
      if (snapshot.session?.kind === 'paid') {
        return
      }
      if (status.status === 'ACTIVE' && status.session) {
        activateTrialSession(status, TRIAL_PLAN_NAME, status.session.endTime, false)
        return
      }
      stopCountdownTimer()
      trialExpiryFired = false
      if (status.status === 'COOLDOWN') {
        commit({
          trialStatus: status,
          trialCountdown: EMPTY_TRIAL_COUNTDOWN,
          session: snapshot.session?.kind === 'trial' ? null : snapshot.session,
          trialExpiredBanner: !status.session,
        })
        return
      }
      commit({
        trialStatus: status,
        trialCountdown: EMPTY_TRIAL_COUNTDOWN,
        session: snapshot.session?.kind === 'trial' ? null : snapshot.session,
        trialExpiredBanner: false,
      })
    } catch {
      return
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

    async syncQuery(query) {
      if (disposed) {
        return
      }
      latestQuery = query
      const nextRouterParam = readRouterParam(query)
      const nextMac = readOptionalParam(query.mac || query.macAddress)

      if (!catalogLoaded) {
        await ensureCatalogLoaded()
      } else if (nextRouterParam !== lastMatchedRouterParam) {
        applyRouterMatch(snapshot.routers, snapshot.plans, nextRouterParam)
      }

      if (disposed) {
        return
      }

      if (nextMac !== lastHydratedMac) {
        lastHydratedMac = nextMac
        if (nextMac) {
          await hydrateTrialStatus(nextMac)
        }
      }
    },

    selectRouter(routerId) {
      if (disposed) {
        return
      }
      const chosen = snapshot.routers.find((r) => r.id === routerId)
      if (!chosen) {
        return
      }
      lastMatchedRouterParam = chosen.id
      const nextSelectedPlan =
        snapshot.selectedPlan &&
        (snapshot.selectedPlan.routerId === chosen.id || snapshot.selectedPlan.router?.id === chosen.id)
          ? snapshot.selectedPlan
          : null
      commit({
        selectedRouter: chosen,
        displayedPlans: filterPlansForRouter(snapshot.plans, chosen),
        selectedPlan: nextSelectedPlan,
        unrecognizedRouterParam: null,
        isChangingLocation: false,
      })
      deps.navigation.setRouterId(chosen.id)
    },

    setChangingLocation(open) {
      if (disposed || snapshot.isChangingLocation === open) {
        return
      }
      commit({ isChangingLocation: open })
    },

    selectPlan(plan) {
      if (disposed || snapshot.selectedPlan === plan) {
        return
      }
      commit({ selectedPlan: plan })
    },

    async startTrial() {
      if (disposed) {
        return
      }
      if (!snapshot.selectedRouter) {
        deps.notifier({ level: 'error', message: 'Please select your hotspot location first' })
        return
      }
      const macAddress = readOptionalParam(latestQuery.mac || latestQuery.macAddress)
      if (!macAddress) {
        deps.notifier({
          level: 'error',
          message: 'Device MAC address not detected from hotspot redirect',
        })
        return
      }
      if (!deps.transport.startTrial || snapshot.trialLoading) {
        return
      }

      const ipAddress = readOptionalParam(latestQuery.ip || latestQuery.ipAddress) ?? undefined
      commit({ trialLoading: true })

      try {
        const outcome = await deps.transport.startTrial({
          routerId: snapshot.selectedRouter.id,
          macAddress,
          ipAddress,
        })
        if (disposed) {
          return
        }

        if (outcome.kind === 'cooldown') {
          stopCountdownTimer()
          trialExpiryFired = false
          const cooldownStatus: TrialStatus = {
            status: 'COOLDOWN',
            isEligible: false,
            inCooldown: true,
            remainingHours: outcome.remainingHours,
            remainingMinutes: outcome.remainingMinutes,
            remainingSeconds: outcome.remainingSeconds,
            cooldownEndsAt: outcome.cooldownEndsAt,
          }
          commit({
            trialStatus: cooldownStatus,
            trialCountdown: EMPTY_TRIAL_COUNTDOWN,
            trialLoading: false,
          })
          const fallbackCooldownMsg = `Free trial in cooldown. Next trial available in ${outcome.remainingHours ?? 0}h ${outcome.remainingMinutes ?? 0}m.`
          deps.notifier({
            level: 'error',
            message: outcome.message || fallbackCooldownMsg,
          })
          return
        }

        let connectResult: ConnectResult | null = null
        if (deps.transport.connect) {
          try {
            connectResult = await deps.transport.connect(outcome.session.sessionToken)
          } catch {
            connectResult = null
          }
        }
        if (disposed) {
          return
        }

        const planName = connectResult?.planName || TRIAL_PLAN_NAME
        const endTime = connectResult?.endTime || outcome.session.endTime
        activateTrialSession(
          {
            status: 'ACTIVE',
            isEligible: false,
            inCooldown: false,
            session: outcome.session,
          },
          planName,
          endTime,
          true
        )
        deps.notifier({ level: 'success', message: '10-minute free trial activated!' })
      } catch (error) {
        if (disposed) {
          return
        }
        commit({ trialLoading: false })
        const message = error instanceof Error ? error.message : 'Failed to activate trial'
        deps.notifier({ level: 'error', message })
      }
    },

    dismissPayment() {
      if (disposed || snapshot.checkout.phase === 'idle') {
        return
      }
      commit({ checkout: { phase: 'idle' } })
    },

    activatePaidSession(planName, endTime) {
      if (disposed) {
        return
      }
      stopCountdownTimer()
      trialExpiryFired = false
      commit({
        session: {
          kind: 'paid',
          status: 'ACTIVE',
          planName,
          endTime,
        },
        trialStatus: null,
        trialCountdown: EMPTY_TRIAL_COUNTDOWN,
        trialExpiredBanner: false,
      })
    },

    dispose() {
      disposed = true
      stopCountdownTimer()
      listeners.clear()
    },
  }
}
