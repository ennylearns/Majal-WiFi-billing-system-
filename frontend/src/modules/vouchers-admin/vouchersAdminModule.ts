import { getErrorMessage } from '../http'
import type {
  GenerateVoucherBatchPayload,
  Voucher,
  VoucherBatch,
  VoucherSummaryKPIs,
} from '../../types'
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

function buildShareMessage(
  planName: string,
  routerName: string,
  vouchers: Voucher[]
): string {
  const header =
    vouchers.length === 1
      ? `WiFi Voucher (${planName} · ${routerName}):`
      : `WiFi Vouchers (${planName} · ${routerName}, ${vouchers.length} codes):`
  const codes = vouchers.map((v) => v.code).join('\n')
  return `${header}\n${codes}`
}

function buildBulkShareMessage(vouchers: Voucher[]): string {
  if (vouchers.length === 0) {
    return ''
  }
  const firstPlan = vouchers[0].plan?.name ?? 'WiFi'
  const firstRouter = vouchers[0].router?.name ?? 'Hotspot'
  const allSame = vouchers.every(
    (v) =>
      (v.plan?.name ?? 'WiFi') === firstPlan &&
      (v.router?.name ?? 'Hotspot') === firstRouter
  )
  if (allSame) {
    return buildShareMessage(firstPlan, firstRouter, vouchers)
  }
  const lines = vouchers.map(
    (v) =>
      `${v.code} (${v.plan?.name ?? 'WiFi'}${v.router?.name ? ` · ${v.router.name}` : ''})`
  )
  return `WiFi Vouchers (${vouchers.length} codes):\n${lines.join('\n')}`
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
    wizardOpen: false,
    generating: false,
    lastGenerated: null,
    selectedIds: [],
    selectedVouchers: [],
    selectedUnusedVouchers: [],
    selectedPrintableVouchers: [],
    allVisibleSelected: false,
    confirmDelete: null,
    deleting: false,
    qrVoucher: null,
    printStudioState: null,
    printingBatchId: null,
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
    if (patch.vouchers !== undefined) {
      const validIds = new Set(next.vouchers.map((voucher) => voucher.id))
      next.selectedIds = next.selectedIds.filter((id) => validIds.has(id))
    }
    if (patch.vouchers !== undefined || patch.selectedIds !== undefined) {
      const selectedSet = new Set(next.selectedIds)
      next.selectedVouchers = next.vouchers.filter((voucher) =>
        selectedSet.has(voucher.id)
      )
      next.selectedUnusedVouchers = next.selectedVouchers.filter(
        (voucher) => voucher.status !== 'REDEEMED'
      )
      next.selectedPrintableVouchers = next.selectedVouchers.filter(
        (voucher) => voucher.effectiveStatus === 'UNUSED'
      )
      next.allVisibleSelected =
        next.vouchers.length > 0 &&
        next.selectedIds.length === next.vouchers.length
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

  async function refreshVouchersAndBatches(): Promise<void> {
    if (disposed) {
      return
    }
    const requestId = ++latestVouchersRequestId
    commit({ refreshing: true, errorMessage: null })
    try {
      const queryParams = buildQueryParams(snapshot)
      const [vouchersRes, batchesRes] = await Promise.all([
        deps.transport.getVouchers(queryParams),
        deps.transport.getVoucherBatches(),
      ])
      if (disposed) {
        return
      }
      const patch: Partial<VouchersAdminSnapshot> = {
        batches: batchesRes,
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
      commit({ refreshing: false, errorMessage: message })
      deps.notifier({ level: 'error', message })
    }
  }

  async function copyText(text: string, successMessage: string): Promise<void> {
    if (disposed) {
      return
    }
    try {
      await deps.clipboard.writeText(text)
      if (!disposed) {
        deps.notifier({ level: 'success', message: successMessage })
      }
    } catch {
      if (!disposed) {
        deps.notifier({ level: 'error', message: 'Clipboard access unavailable' })
      }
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

    openWizard() {
      commit({ wizardOpen: true })
    },

    closeWizard() {
      commit({ wizardOpen: false })
    },

    dismissLastGenerated() {
      commit({ lastGenerated: null })
    },

    async generateBatch(payload: GenerateVoucherBatchPayload) {
      if (disposed) {
        return
      }
      commit({ generating: true })
      try {
        const result = await deps.transport.generateVoucherBatch(payload)
        if (disposed) {
          return
        }
        commit({
          lastGenerated: result,
          wizardOpen: false,
          page: 1,
          generating: false,
        })
        deps.notifier({
          level: 'success',
          message: `Generated ${result.vouchers.length} voucher${result.vouchers.length === 1 ? '' : 's'}`,
        })
        await refreshVouchersAndBatches()
      } catch (error: unknown) {
        if (disposed) {
          return
        }
        commit({ generating: false })
        deps.notifier({
          level: 'error',
          message: getErrorMessage(error, 'Failed to generate voucher batch'),
        })
      }
    },

    toggleSelectVoucher(voucherId: string) {
      const exists = snapshot.selectedIds.includes(voucherId)
      commit({
        selectedIds: exists
          ? snapshot.selectedIds.filter((id) => id !== voucherId)
          : [...snapshot.selectedIds, voucherId],
      })
    },

    toggleSelectAll() {
      commit({
        selectedIds: snapshot.allVisibleSelected
          ? []
          : snapshot.vouchers.map((voucher) => voucher.id),
      })
    },

    clearSelection() {
      commit({ selectedIds: [] })
    },

    copyVoucherCode(voucher: Voucher) {
      return copyText(voucher.code, `Copied ${voucher.code}`)
    },

    copyRowShareMessage(voucher: Voucher) {
      const message = buildShareMessage(
        voucher.plan?.name ?? 'WiFi',
        voucher.router?.name ?? 'Hotspot',
        [voucher]
      )
      return copyText(message, `Copied message for ${voucher.code}`)
    },

    async copyGeneratedShareMessage() {
      if (!snapshot.lastGenerated) {
        return
      }
      const message = buildShareMessage(
        snapshot.lastGenerated.batch.plan.name,
        snapshot.lastGenerated.batch.router.name,
        snapshot.lastGenerated.vouchers
      )
      await copyText(message, 'Voucher message copied to clipboard')
    },

    async copySelectedCodes() {
      if (snapshot.selectedVouchers.length === 0) {
        return
      }
      await copyText(
        snapshot.selectedVouchers.map((v) => v.code).join('\n'),
        `Copied ${snapshot.selectedVouchers.length} code${snapshot.selectedVouchers.length === 1 ? '' : 's'}`
      )
    },

    async copySelectedShareMessage() {
      if (snapshot.selectedVouchers.length === 0) {
        return
      }
      await copyText(
        buildBulkShareMessage(snapshot.selectedVouchers),
        'Selected voucher message copied'
      )
    },

    requestDeleteVoucher(voucher: Voucher) {
      commit({ confirmDelete: { kind: 'single', voucher } })
    },

    requestBulkDelete() {
      if (snapshot.selectedUnusedVouchers.length === 0) {
        return
      }
      commit({
        confirmDelete: { kind: 'bulk', vouchers: snapshot.selectedUnusedVouchers },
      })
    },

    requestDeleteBatchUnused(batch: VoucherBatch) {
      commit({ confirmDelete: { kind: 'batch', batch } })
    },

    cancelDelete() {
      commit({ confirmDelete: null })
    },

    async confirmDeleteAction() {
      const target = snapshot.confirmDelete
      if (!target || disposed) {
        return
      }
      commit({ deleting: true })
      try {
        if (target.kind === 'single') {
          await deps.transport.deleteVoucher(target.voucher.id)
          if (disposed) {
            return
          }
          commit({
            selectedIds: snapshot.selectedIds.filter(
              (id) => id !== target.voucher.id
            ),
            confirmDelete: null,
            deleting: false,
          })
          deps.notifier({
            level: 'success',
            message: `Deleted voucher ${target.voucher.code}`,
          })
        } else if (target.kind === 'bulk') {
          const ids = target.vouchers.map((v) => v.id)
          const result = await deps.transport.bulkDeleteVouchers(ids)
          if (disposed) {
            return
          }
          commit({
            selectedIds: [],
            confirmDelete: null,
            deleting: false,
          })
          deps.notifier({
            level: 'success',
            message: `Deleted ${result.deletedCount} unused voucher${result.deletedCount === 1 ? '' : 's'}`,
          })
        } else {
          const result = await deps.transport.deleteUnusedBatchVouchers(
            target.batch.id
          )
          if (disposed) {
            return
          }
          const shouldClearBatchFilter =
            snapshot.batchFilterId === target.batch.id && result.batchDeleted
          commit({
            ...(shouldClearBatchFilter ? { batchFilterId: null } : {}),
            confirmDelete: null,
            deleting: false,
          })
          deps.notifier({
            level: 'success',
            message: `Deleted ${result.deletedCount} unused voucher${result.deletedCount === 1 ? '' : 's'}`,
          })
        }
        await refreshVouchersAndBatches()
      } catch (error: unknown) {
        if (disposed) {
          return
        }
        commit({ deleting: false })
        deps.notifier({
          level: 'error',
          message: getErrorMessage(error, 'Failed to delete voucher'),
        })
      }
    },

    openQrModal(voucher: Voucher) {
      commit({ qrVoucher: voucher })
    },

    closeQrModal() {
      commit({ qrVoucher: null })
    },

    closePrintStudio() {
      commit({ printStudioState: null })
    },

    openPrintGenerated() {
      if (!snapshot.lastGenerated) {
        return
      }
      commit({
        printStudioState: {
          vouchers: snapshot.lastGenerated.vouchers,
          title: snapshot.lastGenerated.batch.plan.name,
        },
      })
    },

    openPrintSelected() {
      if (snapshot.selectedVouchers.length === 0) {
        return
      }
      if (snapshot.selectedPrintableVouchers.length === 0) {
        deps.notifier({
          level: 'error',
          message: 'Select at least one unused voucher to print',
        })
        return
      }
      commit({
        printStudioState: {
          vouchers: snapshot.selectedPrintableVouchers,
          title: 'Selected vouchers',
        },
      })
    },

    async openPrintBatchUnused(batch: VoucherBatch) {
      if (disposed) {
        return
      }
      commit({ printingBatchId: batch.id })
      try {
        const response = await deps.transport.getVouchers({
          batchId: batch.id,
          status: 'UNUSED',
          limit: 1000,
        })
        if (disposed) {
          return
        }
        const unused = response.vouchers.filter(
          (voucher) => voucher.effectiveStatus === 'UNUSED'
        )
        commit({
          printStudioState: { vouchers: unused, title: batch.plan?.name },
          printingBatchId: null,
        })
      } catch (error: unknown) {
        if (disposed) {
          return
        }
        commit({ printingBatchId: null })
        deps.notifier({
          level: 'error',
          message: getErrorMessage(error, 'Failed to load batch vouchers'),
        })
      }
    },
  }
}
