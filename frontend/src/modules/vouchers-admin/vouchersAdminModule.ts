import { getErrorMessage } from '../http'
import type { VoucherSummaryKPIs } from '../../types'
import type {
  VoucherListQueryParams,
  VoucherPagination,
  VouchersAdminClipboard,
  VouchersAdminModule,
  VouchersAdminNotifier,
  VouchersAdminSnapshot,
  VouchersAdminTab,
  VouchersAdminTransport,
  VoucherSortOrder,
  VoucherStatusFilter,
} from './types'

export interface VouchersAdminModuleDeps {
  transport: VouchersAdminTransport
  clipboard: VouchersAdminClipboard
  notifier: VouchersAdminNotifier
  operatorSlug?: string
}

const EMPTY_SUMMARY: VoucherSummaryKPIs = {
  totalGenerated: 0,
  totalBatches: 0,
  unusedCount: 0,
  unusedValue: 0,
  redeemedCount: 0,
  redeemedPercentage: 0,
  soldValue: 0,
}

const EMPTY_PAGINATION: VoucherPagination = {
  page: 1,
  limit: 50,
  total: 0,
  pages: 1,
}

function computeHasActiveFilters(snapshot: {
  statusFilter: VoucherStatusFilter
  planFilterId: string
  batchFilterId: string | null
  searchInput: string
}): boolean {
  return Boolean(
    snapshot.statusFilter !== 'ALL' ||
      snapshot.planFilterId ||
      snapshot.batchFilterId ||
      snapshot.searchInput.trim() !== ''
  )
}

function buildQueryParams(snapshot: VouchersAdminSnapshot): VoucherListQueryParams | undefined {
  const params: VoucherListQueryParams = {}
  if (snapshot.statusFilter !== 'ALL') {
    params.status = snapshot.statusFilter
  }
  if (snapshot.planFilterId) {
    params.planId = snapshot.planFilterId
  }
  if (snapshot.batchFilterId) {
    params.batchId = snapshot.batchFilterId
  }
  if (snapshot.searchInput.trim() !== '') {
    params.search = snapshot.searchInput.trim()
  }
  if (snapshot.sortOrder !== 'newest') {
    params.sort = snapshot.sortOrder
  }
  if (snapshot.page > 1) {
    params.page = snapshot.page
  }
  return Object.keys(params).length > 0 ? params : undefined
}

export function createVouchersAdminModule(
  deps: VouchersAdminModuleDeps
): VouchersAdminModule {
  let snapshot: VouchersAdminSnapshot = {
    activeTab: 'all',
    vouchers: [],
    summary: EMPTY_SUMMARY,
    stockByPlan: [],
    pagination: EMPTY_PAGINATION,
    page: 1,
    batches: [],
    plans: [],
    routers: [],
    activePlans: [],
    activeRouters: [],
    statusFilter: 'ALL',
    planFilterId: '',
    batchFilterId: null,
    sortOrder: 'newest',
    searchInput: '',
    hasActiveFilters: false,
    loading: true,
    refreshing: false,
    errorMessage: null,
    resolvedOperatorSlug: deps.operatorSlug?.trim() || undefined,
  }

  const listeners = new Set<() => void>()
  let disposed = false
  let latestVouchersRequestId = 0

  function commit(patch: Partial<VouchersAdminSnapshot>) {
    if (disposed) {
      return
    }
    const next: VouchersAdminSnapshot = { ...snapshot, ...patch }
    next.hasActiveFilters = computeHasActiveFilters(next)
    if (patch.plans !== undefined) {
      next.activePlans = next.plans.filter((plan) => plan.isActive)
    }
    if (patch.routers !== undefined) {
      next.activeRouters = next.routers.filter((router) => router.isActive)
    }
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  async function loadAll(isRefresh: boolean): Promise<void> {
    if (disposed) {
      return
    }
    const requestId = ++latestVouchersRequestId
    if (isRefresh) {
      commit({ refreshing: true, errorMessage: null })
    } else {
      commit({ loading: true, errorMessage: null })
    }

    try {
      const queryParams = buildQueryParams(snapshot)
      const [vouchersRes, batchesRes, plansRes, routersRes, onboardingRes] =
        await Promise.all([
          deps.transport.getVouchers(queryParams),
          deps.transport.getVoucherBatches(),
          deps.transport.getPlans(),
          deps.transport.getRouters(),
          deps.transport.getOnboardingStatus().catch(() => null),
        ])

      if (disposed) {
        return
      }

      const fetchedSlug = onboardingRes?.operatorSlug?.trim() || undefined
      const resolvedOperatorSlug =
        deps.operatorSlug?.trim() || fetchedSlug || snapshot.resolvedOperatorSlug

      const patch: Partial<VouchersAdminSnapshot> = {
        batches: batchesRes,
        plans: plansRes,
        routers: routersRes,
        resolvedOperatorSlug,
        loading: false,
        refreshing: false,
      }

      if (requestId === latestVouchersRequestId) {
        patch.vouchers = vouchersRes.vouchers
        patch.pagination = vouchersRes.pagination ?? EMPTY_PAGINATION
        patch.summary = vouchersRes.summary ?? EMPTY_SUMMARY
        patch.stockByPlan = vouchersRes.stockByPlan ?? []
      }

      commit(patch)
    } catch (error: unknown) {
      if (disposed) {
        return
      }
      const message = getErrorMessage(error, 'Failed to load vouchers')
      commit({
        loading: false,
        refreshing: false,
        errorMessage: message,
      })
      deps.notifier({ level: 'error', message })
    }
  }

  async function fetchVouchersOnly(): Promise<void> {
    if (disposed) {
      return
    }
    const requestId = ++latestVouchersRequestId
    try {
      const queryParams = buildQueryParams(snapshot)
      const vouchersRes = await deps.transport.getVouchers(queryParams)
      if (disposed || requestId !== latestVouchersRequestId) {
        return
      }
      commit({
        vouchers: vouchersRes.vouchers,
        pagination: vouchersRes.pagination ?? EMPTY_PAGINATION,
        summary: vouchersRes.summary ?? EMPTY_SUMMARY,
        stockByPlan: vouchersRes.stockByPlan ?? [],
        errorMessage: null,
      })
    } catch (error: unknown) {
      if (disposed || requestId !== latestVouchersRequestId) {
        return
      }
      const message = getErrorMessage(error, 'Failed to load vouchers')
      commit({ errorMessage: message })
      deps.notifier({ level: 'error', message })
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
      listeners.clear()
    },

    loadInitial() {
      return loadAll(false)
    },

    refresh() {
      return loadAll(true)
    },

    setActiveTab(tab: VouchersAdminTab) {
      commit({ activeTab: tab })
    },

    setStatusFilter(status: VoucherStatusFilter) {
      commit({ statusFilter: status, page: 1 })
      return fetchVouchersOnly()
    },

    setPlanFilter(planId: string) {
      commit({ planFilterId: planId, page: 1 })
      return fetchVouchersOnly()
    },

    setSortOrder(sort: VoucherSortOrder) {
      commit({ sortOrder: sort, page: 1 })
      return fetchVouchersOnly()
    },

    setSearchInput(search: string) {
      commit({ searchInput: search, page: 1 })
      return fetchVouchersOnly()
    },

    toggleStockPlanFilter(planId: string) {
      const nextPlanId = snapshot.planFilterId === planId ? '' : planId
      commit({ planFilterId: nextPlanId, page: 1, activeTab: 'all' })
      return fetchVouchersOnly()
    },

    viewBatchCodes(batchId: string) {
      commit({ batchFilterId: batchId, page: 1, activeTab: 'all' })
      return fetchVouchersOnly()
    },

    clearBatchFilter() {
      commit({ batchFilterId: null, page: 1 })
      return fetchVouchersOnly()
    },

    clearAllFilters() {
      commit({
        statusFilter: 'ALL',
        planFilterId: '',
        batchFilterId: null,
        searchInput: '',
        sortOrder: 'newest',
        page: 1,
      })
      return fetchVouchersOnly()
    },

    async setPage(nextPage: number) {
      const maxPages = Math.max(1, snapshot.pagination.pages)
      const clamped = Math.min(maxPages, Math.max(1, nextPage))
      if (clamped === snapshot.page) {
        return
      }
      commit({ page: clamped })
      await fetchVouchersOnly()
    },
  }
}
