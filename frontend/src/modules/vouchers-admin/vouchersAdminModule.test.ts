import { describe, expect, it, vi } from 'vitest'
import { createVouchersAdminModule } from './vouchersAdminModule'
import type {
  VouchersAdminClipboard,
  VouchersAdminNotice,
  VouchersAdminNotifier,
  VouchersAdminTransport,
} from './types'
import type {
  OnboardingStatus,
  Plan,
  Router,
  Voucher,
  VoucherBatch,
  VoucherListResponse,
} from '../../types'

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: 'plan-1',
    name: '1 Hour',
    price: 500,
    duration: 60,
    dataLimit: 'Unlimited',
    speedLimit: '10Mbps',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeRouter(overrides: Partial<Router> = {}): Router {
  return {
    id: 'router-1',
    name: 'Main Router',
    location: 'Lobby',
    host: '10.0.0.1',
    port: 8728,
    username: 'admin',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeVoucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: 'v-1',
    operatorId: 'op-1',
    batchId: 'batch-1',
    planId: 'plan-1',
    routerId: 'router-1',
    code: 'ABCD',
    status: 'UNUSED',
    effectiveStatus: 'UNUSED',
    expiresAt: null,
    redeemedAt: null,
    sessionId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeBatch(overrides: Partial<VoucherBatch> = {}): VoucherBatch {
  return {
    id: 'batch-1',
    operatorId: 'op-1',
    planId: 'plan-1',
    routerId: 'router-1',
    quantity: 10,
    expiresAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    totalCount: 10,
    unusedCount: 8,
    redeemedCount: 2,
    expiredCount: 0,
    ...overrides,
  }
}

function makeVoucherList(
  overrides: Partial<VoucherListResponse> = {}
): VoucherListResponse {
  return {
    vouchers: [makeVoucher()],
    summary: {
      totalGenerated: 10,
      totalBatches: 1,
      unusedCount: 8,
      unusedValue: 4000,
      redeemedCount: 2,
      redeemedPercentage: 20,
      soldValue: 1000,
    },
    stockByPlan: [
      {
        planId: 'plan-1',
        planName: '1 Hour',
        planPrice: 500,
        total: 10,
        unused: 8,
        redeemed: 2,
        expired: 0,
      },
    ],
    pagination: { page: 1, limit: 50, total: 1, pages: 1 },
    ...overrides,
  }
}

function createHarness(overrides: Partial<VouchersAdminTransport> = {}) {
  const notices: VouchersAdminNotice[] = []
  const notifier: VouchersAdminNotifier = (notice) => {
    notices.push(notice)
  }
  const clipboard: VouchersAdminClipboard = {
    writeText: vi.fn().mockResolvedValue(undefined),
  }

  const transport: VouchersAdminTransport = {
    getVouchers: vi.fn().mockResolvedValue(makeVoucherList()),
    getVoucherBatches: vi.fn().mockResolvedValue([makeBatch()]),
    generateVoucherBatch: vi.fn(),
    deleteVoucher: vi.fn(),
    bulkDeleteVouchers: vi.fn(),
    deleteUnusedBatchVouchers: vi.fn(),
    getPlans: vi.fn().mockResolvedValue([
      makePlan({ id: 'plan-1', isActive: true }),
      makePlan({ id: 'plan-2', name: 'Archived', isActive: false }),
    ]),
    getRouters: vi.fn().mockResolvedValue([
      makeRouter({ id: 'router-1', isActive: true }),
      makeRouter({ id: 'router-2', name: 'Offline', isActive: false }),
    ]),
    getOnboardingStatus: vi.fn().mockResolvedValue({
      gatewayConfigured: true,
      routerProvisioned: true,
      planCreated: true,
      completed: true,
      operatorSlug: 'majal-cafe',
    } satisfies OnboardingStatus),
    ...overrides,
  }

  const module = createVouchersAdminModule({
    transport,
    clipboard,
    notifier,
  })

  return { module, transport, clipboard, notices }
}

describe('vouchersAdminModule', () => {
  it('loads all 5 resources on loadInitial and derives activePlans, activeRouters, and resolvedOperatorSlug', async () => {
    const { module, transport, notices } = createHarness()

    await module.loadInitial()

    const snap = module.getSnapshot()
    expect(transport.getVouchers).toHaveBeenCalledTimes(1)
    expect(transport.getVouchers).toHaveBeenCalledWith(undefined)
    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1)
    expect(transport.getPlans).toHaveBeenCalledTimes(1)
    expect(transport.getRouters).toHaveBeenCalledTimes(1)
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(1)

    expect(snap.loading).toBe(false)
    expect(snap.refreshing).toBe(false)
    expect(snap.errorMessage).toBeNull()
    expect(snap.vouchers).toHaveLength(1)
    expect(snap.batches).toHaveLength(1)
    expect(snap.plans).toHaveLength(2)
    expect(snap.activePlans.map((p) => p.id)).toEqual(['plan-1'])
    expect(snap.routers).toHaveLength(2)
    expect(snap.activeRouters.map((r) => r.id)).toEqual(['router-1'])
    expect(snap.resolvedOperatorSlug).toBe('majal-cafe')
    expect(snap.hasActiveFilters).toBe(false)
    expect(notices).toEqual([])
  })

  it('tolerates onboarding failure on loadInitial without failing the load', async () => {
    const { module, notices } = createHarness({
      getOnboardingStatus: vi.fn().mockRejectedValue(new Error('Onboarding 500')),
    })

    await module.loadInitial()

    const snap = module.getSnapshot()
    expect(snap.loading).toBe(false)
    expect(snap.errorMessage).toBeNull()
    expect(snap.vouchers).toHaveLength(1)
    expect(snap.resolvedOperatorSlug).toBeUndefined()
    expect(notices).toEqual([])
  })

  it('sets inline errorMessage and emits error notice on loadInitial failure, then recovers on retry', async () => {
    const getVouchers = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(makeVoucherList())
    const { module, notices } = createHarness({ getVouchers })

    await module.loadInitial()

    expect(module.getSnapshot().loading).toBe(false)
    expect(module.getSnapshot().errorMessage).toBe('Network down')
    expect(notices).toEqual([{ level: 'error', message: 'Network down' }])

    await module.loadInitial()

    expect(module.getSnapshot().loading).toBe(false)
    expect(module.getSnapshot().errorMessage).toBeNull()
    expect(module.getSnapshot().vouchers).toHaveLength(1)
  })

  it('refresh toggles refreshing while preserving existing content and surfaces errors without clearing data', async () => {
    let resolveSecond!: (value: VoucherListResponse) => void
    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [makeVoucher({ code: 'INIT' })] }))
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveSecond = resolve
          })
      )
      .mockRejectedValueOnce(new Error('Refresh failed'))

    const { module, transport, notices } = createHarness({ getVouchers })
    await module.loadInitial()

    const refreshPromise = module.refresh()
    expect(module.getSnapshot().refreshing).toBe(true)
    expect(module.getSnapshot().loading).toBe(false)
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(['INIT'])

    resolveSecond(makeVoucherList({ vouchers: [makeVoucher({ code: 'NEXT' })] }))
    await refreshPromise

    expect(module.getSnapshot().refreshing).toBe(false)
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(['NEXT'])
    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(2)
    expect(transport.getPlans).toHaveBeenCalledTimes(2)
    expect(transport.getRouters).toHaveBeenCalledTimes(2)
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(2)

    await module.refresh()
    expect(module.getSnapshot().refreshing).toBe(false)
    expect(module.getSnapshot().errorMessage).toBe('Refresh failed')
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(['NEXT'])
    expect(notices).toEqual([{ level: 'error', message: 'Refresh failed' }])
  })

  it('switches tabs without network requests and resets page to 1 while fetching vouchers only on filter/sort/search transitions', async () => {
    const getVouchers = vi
      .fn()
      .mockResolvedValue(
        makeVoucherList({ pagination: { page: 1, limit: 50, total: 150, pages: 3 } })
      )
    const { module, transport } = createHarness({ getVouchers })
    await module.loadInitial()

    module.setActiveTab('batches')
    expect(module.getSnapshot().activeTab).toBe('batches')
    expect(getVouchers).toHaveBeenCalledTimes(1)

    await module.setPage(2)
    expect(module.getSnapshot().page).toBe(2)
    expect(getVouchers).toHaveBeenLastCalledWith({ page: 2 })

    await module.setStatusFilter('UNUSED')
    expect(module.getSnapshot().page).toBe(1)
    expect(module.getSnapshot().statusFilter).toBe('UNUSED')
    expect(module.getSnapshot().hasActiveFilters).toBe(true)
    expect(getVouchers).toHaveBeenLastCalledWith({ status: 'UNUSED' })

    await module.setPage(2)
    await module.setPlanFilter('plan-1')
    expect(module.getSnapshot().page).toBe(1)
    expect(module.getSnapshot().planFilterId).toBe('plan-1')
    expect(getVouchers).toHaveBeenLastCalledWith({ status: 'UNUSED', planId: 'plan-1' })

    await module.setPage(2)
    await module.setSortOrder('code_asc')
    expect(module.getSnapshot().page).toBe(1)
    expect(module.getSnapshot().sortOrder).toBe('code_asc')
    expect(getVouchers).toHaveBeenLastCalledWith({
      status: 'UNUSED',
      planId: 'plan-1',
      sort: 'code_asc',
    })

    await module.setPage(2)
    await module.setSearchInput('  ABCD  ')
    expect(module.getSnapshot().page).toBe(1)
    expect(module.getSnapshot().searchInput).toBe('  ABCD  ')
    expect(getVouchers).toHaveBeenLastCalledWith({
      status: 'UNUSED',
      planId: 'plan-1',
      search: 'ABCD',
      sort: 'code_asc',
    })

    await module.clearAllFilters()
    expect(module.getSnapshot().page).toBe(1)
    expect(module.getSnapshot().statusFilter).toBe('ALL')
    expect(module.getSnapshot().planFilterId).toBe('')
    expect(module.getSnapshot().batchFilterId).toBeNull()
    expect(module.getSnapshot().searchInput).toBe('')
    expect(module.getSnapshot().sortOrder).toBe('newest')
    expect(module.getSnapshot().hasActiveFilters).toBe(false)
    expect(getVouchers).toHaveBeenLastCalledWith(undefined)

    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1)
    expect(transport.getPlans).toHaveBeenCalledTimes(1)
    expect(transport.getRouters).toHaveBeenCalledTimes(1)
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(1)
  })

  it('handles stock-by-plan toggle, batch view-codes drill-down, batch-filter clear, and bounded pagination', async () => {
    const getVouchers = vi
      .fn()
      .mockResolvedValue(
        makeVoucherList({ pagination: { page: 1, limit: 50, total: 100, pages: 2 } })
      )
    const { module, transport } = createHarness({ getVouchers })
    await module.loadInitial()

    module.setActiveTab('batches')
    await module.toggleStockPlanFilter('plan-1')
    expect(module.getSnapshot().activeTab).toBe('all')
    expect(module.getSnapshot().planFilterId).toBe('plan-1')
    expect(module.getSnapshot().page).toBe(1)
    expect(getVouchers).toHaveBeenLastCalledWith({ planId: 'plan-1' })

    await module.toggleStockPlanFilter('plan-1')
    expect(module.getSnapshot().planFilterId).toBe('')
    expect(module.getSnapshot().hasActiveFilters).toBe(false)

    module.setActiveTab('batches')
    await module.viewBatchCodes('batch-9')
    expect(module.getSnapshot().activeTab).toBe('all')
    expect(module.getSnapshot().batchFilterId).toBe('batch-9')
    expect(module.getSnapshot().hasActiveFilters).toBe(true)
    expect(getVouchers).toHaveBeenLastCalledWith({ batchId: 'batch-9' })

    await module.clearBatchFilter()
    expect(module.getSnapshot().batchFilterId).toBeNull()
    expect(module.getSnapshot().hasActiveFilters).toBe(false)

    const callsBeforeBounds = getVouchers.mock.calls.length
    await module.setPage(0)
    expect(module.getSnapshot().page).toBe(1)
    expect(getVouchers).toHaveBeenCalledTimes(callsBeforeBounds)

    await module.setPage(99)
    expect(module.getSnapshot().page).toBe(2)
    expect(getVouchers).toHaveBeenLastCalledWith({ page: 2 })

    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1)
  })

  it('discards stale out-of-order voucher-list responses using a monotonic request ID', async () => {
    let resolveSlow!: (value: VoucherListResponse) => void
    let resolveFast!: (value: VoucherListResponse) => void
    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [makeVoucher({ code: 'INIT' })] }))
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveSlow = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveFast = resolve
          })
      )

    const { module } = createHarness({ getVouchers })
    await module.loadInitial()

    const slowSearch = module.setSearchInput('OLD')
    const fastSearch = module.setSearchInput('NEW')

    resolveFast(makeVoucherList({ vouchers: [makeVoucher({ code: 'NEW1' })] }))
    await fastSearch
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(['NEW1'])

    resolveSlow(makeVoucherList({ vouchers: [makeVoucher({ code: 'OLD1' })] }))
    await slowSearch
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(['NEW1'])
  })

  it('stops listener notifications and state mutations from in-flight requests after dispose()', async () => {
    let resolveLoad!: (value: VoucherListResponse) => void
    const getVouchers = vi.fn().mockImplementationOnce(
      () =>
        new Promise<VoucherListResponse>((resolve) => {
          resolveLoad = resolve
        })
    )

    const { module } = createHarness({ getVouchers })
    const listener = vi.fn()
    module.subscribe(listener)

    const loadPromise = module.loadInitial()
    const callsBeforeDispose = listener.mock.calls.length

    module.dispose()
    resolveLoad(makeVoucherList({ vouchers: [makeVoucher({ code: 'LATE' })] }))
    await loadPromise

    expect(listener).toHaveBeenCalledTimes(callsBeforeDispose)
    expect(module.getSnapshot().vouchers).toEqual([])
    expect(module.getSnapshot().loading).toBe(true)
  })
})
