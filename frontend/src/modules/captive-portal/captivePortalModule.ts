import type { Plan, PublicRouter } from '../../types'
import type {
  CaptivePortalClock,
  CaptivePortalModule,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalQuery,
  CaptivePortalSnapshot,
  CaptivePortalTransport,
} from './types'

export interface CaptivePortalModuleDeps {
  transport: CaptivePortalTransport
  navigation: CaptivePortalNavigation
  clock: CaptivePortalClock
  notifier: CaptivePortalNotifier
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
  trialCountdown: {
    display: '',
    remainingSeconds: 0,
    isExpired: false,
    isWarning: false,
  },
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

function readRouterParam(query: CaptivePortalQuery): string | null {
  const raw = query.routerId || query.router
  if (!raw || raw.trim() === '') {
    return null
  }
  return raw.trim()
}

export function createCaptivePortalModule(deps: CaptivePortalModuleDeps): CaptivePortalModule {
  let snapshot: CaptivePortalSnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()
  let disposed = false
  let catalogLoaded = false
  let loadPromise: Promise<void> | null = null
  let latestQuery: CaptivePortalQuery = {}
  let lastMatchedRouterParam: string | null | undefined = undefined

  function commit(patch: Partial<CaptivePortalSnapshot>) {
    if (disposed) {
      return
    }
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) {
      listener()
    }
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

      if (!catalogLoaded) {
        await ensureCatalogLoaded()
        return
      }

      if (nextRouterParam !== lastMatchedRouterParam) {
        applyRouterMatch(snapshot.routers, snapshot.plans, nextRouterParam)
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

    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
