import { describe, expect, it, vi } from "vitest";
import { createVouchersAdminModule } from "./vouchersAdminModule";
import type {
  VouchersAdminClipboard,
  VouchersAdminNotice,
  VouchersAdminNotifier,
  VouchersAdminTransport,
} from "./types";
import type {
  GeneratedVoucherBatchResponse,
  OnboardingStatus,
  Plan,
  Router,
  Voucher,
  VoucherBatch,
  VoucherListResponse,
} from "../../types";

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: "plan-1",
    name: "1 Hour",
    price: 500,
    duration: 60,
    dataLimit: "Unlimited",
    speedLimit: "10Mbps",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRouter(overrides: Partial<Router> = {}): Router {
  return {
    id: "router-1",
    name: "Main Router",
    location: "Lobby",
    host: "10.0.0.1",
    port: 8728,
    username: "admin",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeVoucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: "v-1",
    operatorId: "op-1",
    batchId: "batch-1",
    planId: "plan-1",
    routerId: "router-1",
    code: "ABCD",
    status: "UNUSED",
    effectiveStatus: "UNUSED",
    expiresAt: null,
    redeemedAt: null,
    sessionId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeBatch(overrides: Partial<VoucherBatch> = {}): VoucherBatch {
  return {
    id: "batch-1",
    operatorId: "op-1",
    planId: "plan-1",
    routerId: "router-1",
    quantity: 10,
    expiresAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    totalCount: 10,
    unusedCount: 8,
    redeemedCount: 2,
    expiredCount: 0,
    ...overrides,
  };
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
        planId: "plan-1",
        planName: "1 Hour",
        planPrice: 500,
        total: 10,
        unused: 8,
        redeemed: 2,
        expired: 0,
      },
    ],
    pagination: { page: 1, limit: 50, total: 1, pages: 1 },
    ...overrides,
  };
}

function createHarness(overrides: Partial<VouchersAdminTransport> = {}) {
  const notices: VouchersAdminNotice[] = [];
  const notifier: VouchersAdminNotifier = (notice) => {
    notices.push(notice);
  };
  const clipboard: VouchersAdminClipboard = {
    writeText: vi.fn().mockResolvedValue(undefined),
  };

  const transport: VouchersAdminTransport = {
    getVouchers: vi.fn().mockResolvedValue(makeVoucherList()),
    getVoucherBatches: vi.fn().mockResolvedValue([makeBatch()]),
    generateVoucherBatch: vi.fn(),
    deleteVoucher: vi.fn(),
    bulkDeleteVouchers: vi.fn(),
    deleteUnusedBatchVouchers: vi.fn(),
    getPlans: vi
      .fn()
      .mockResolvedValue([
        makePlan({ id: "plan-1", isActive: true }),
        makePlan({ id: "plan-2", name: "Archived", isActive: false }),
      ]),
    getRouters: vi
      .fn()
      .mockResolvedValue([
        makeRouter({ id: "router-1", isActive: true }),
        makeRouter({ id: "router-2", name: "Offline", isActive: false }),
      ]),
    getOnboardingStatus: vi.fn().mockResolvedValue({
      gatewayConfigured: true,
      routerProvisioned: true,
      planCreated: true,
      completed: true,
      operatorSlug: "majal-cafe",
    } satisfies OnboardingStatus),
    ...overrides,
  };

  const module = createVouchersAdminModule({
    transport,
    clipboard,
    notifier,
  });

  return { module, transport, clipboard, notices };
}

describe("vouchersAdminModule", () => {
  it("loads all 5 resources on loadInitial and derives activePlans, activeRouters, and resolvedOperatorSlug", async () => {
    const { module, transport, notices } = createHarness();

    await module.loadInitial();

    const snap = module.getSnapshot();
    expect(transport.getVouchers).toHaveBeenCalledTimes(1);
    expect(transport.getVouchers).toHaveBeenCalledWith(undefined);
    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1);
    expect(transport.getPlans).toHaveBeenCalledTimes(1);
    expect(transport.getRouters).toHaveBeenCalledTimes(1);
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(1);

    expect(snap.loading).toBe(false);
    expect(snap.refreshing).toBe(false);
    expect(snap.errorMessage).toBeNull();
    expect(snap.vouchers).toHaveLength(1);
    expect(snap.batches).toHaveLength(1);
    expect(snap.plans).toHaveLength(2);
    expect(snap.activePlans.map((p) => p.id)).toEqual(["plan-1"]);
    expect(snap.routers).toHaveLength(2);
    expect(snap.activeRouters.map((r) => r.id)).toEqual(["router-1"]);
    expect(snap.resolvedOperatorSlug).toBe("majal-cafe");
    expect(snap.hasActiveFilters).toBe(false);
    expect(notices).toEqual([]);
  });

  it("tolerates onboarding failure on loadInitial without failing the load", async () => {
    const { module, notices } = createHarness({
      getOnboardingStatus: vi
        .fn()
        .mockRejectedValue(new Error("Onboarding 500")),
    });

    await module.loadInitial();

    const snap = module.getSnapshot();
    expect(snap.loading).toBe(false);
    expect(snap.errorMessage).toBeNull();
    expect(snap.vouchers).toHaveLength(1);
    expect(snap.resolvedOperatorSlug).toBeUndefined();
    expect(notices).toEqual([]);
  });

  it("sets inline errorMessage and emits error notice on loadInitial failure, then recovers on retry", async () => {
    const getVouchers = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(makeVoucherList());
    const { module, notices } = createHarness({ getVouchers });

    await module.loadInitial();

    expect(module.getSnapshot().loading).toBe(false);
    expect(module.getSnapshot().errorMessage).toBe("Network down");
    expect(notices).toEqual([{ level: "error", message: "Network down" }]);

    await module.loadInitial();

    expect(module.getSnapshot().loading).toBe(false);
    expect(module.getSnapshot().errorMessage).toBeNull();
    expect(module.getSnapshot().vouchers).toHaveLength(1);
  });

  it("refresh toggles refreshing while preserving existing content and surfaces errors without clearing data", async () => {
    let resolveSecond!: (value: VoucherListResponse) => void;
    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(
        makeVoucherList({ vouchers: [makeVoucher({ code: "INIT" })] })
      )
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveSecond = resolve;
          })
      )
      .mockRejectedValueOnce(new Error("Refresh failed"));

    const { module, transport, notices } = createHarness({ getVouchers });
    await module.loadInitial();

    const refreshPromise = module.refresh();
    expect(module.getSnapshot().refreshing).toBe(true);
    expect(module.getSnapshot().loading).toBe(false);
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(["INIT"]);

    resolveSecond(
      makeVoucherList({ vouchers: [makeVoucher({ code: "NEXT" })] })
    );
    await refreshPromise;

    expect(module.getSnapshot().refreshing).toBe(false);
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(["NEXT"]);
    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(2);
    expect(transport.getPlans).toHaveBeenCalledTimes(2);
    expect(transport.getRouters).toHaveBeenCalledTimes(2);
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(2);

    await module.refresh();
    expect(module.getSnapshot().refreshing).toBe(false);
    expect(module.getSnapshot().errorMessage).toBe("Refresh failed");
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(["NEXT"]);
    expect(notices).toEqual([{ level: "error", message: "Refresh failed" }]);
  });

  it("switches tabs without network requests and resets page to 1 while fetching vouchers only on filter/sort/search transitions", async () => {
    const getVouchers = vi
      .fn()
      .mockResolvedValue(
        makeVoucherList({
          pagination: { page: 1, limit: 50, total: 150, pages: 3 },
        })
      );
    const { module, transport } = createHarness({ getVouchers });
    await module.loadInitial();

    module.setActiveTab("batches");
    expect(module.getSnapshot().activeTab).toBe("batches");
    expect(getVouchers).toHaveBeenCalledTimes(1);

    await module.setPage(2);
    expect(module.getSnapshot().page).toBe(2);
    expect(getVouchers).toHaveBeenLastCalledWith({ page: 2 });

    await module.setStatusFilter("UNUSED");
    expect(module.getSnapshot().page).toBe(1);
    expect(module.getSnapshot().statusFilter).toBe("UNUSED");
    expect(module.getSnapshot().hasActiveFilters).toBe(true);
    expect(getVouchers).toHaveBeenLastCalledWith({ status: "UNUSED" });

    await module.setPage(2);
    await module.setPlanFilter("plan-1");
    expect(module.getSnapshot().page).toBe(1);
    expect(module.getSnapshot().planFilterId).toBe("plan-1");
    expect(getVouchers).toHaveBeenLastCalledWith({
      status: "UNUSED",
      planId: "plan-1",
    });

    await module.setPage(2);
    await module.setSortOrder("code_asc");
    expect(module.getSnapshot().page).toBe(1);
    expect(module.getSnapshot().sortOrder).toBe("code_asc");
    expect(getVouchers).toHaveBeenLastCalledWith({
      status: "UNUSED",
      planId: "plan-1",
      sort: "code_asc",
    });

    await module.setPage(2);
    await module.setSearchInput("  ABCD  ");
    expect(module.getSnapshot().page).toBe(1);
    expect(module.getSnapshot().searchInput).toBe("  ABCD  ");
    expect(getVouchers).toHaveBeenLastCalledWith({
      status: "UNUSED",
      planId: "plan-1",
      search: "ABCD",
      sort: "code_asc",
    });

    await module.clearAllFilters();
    expect(module.getSnapshot().page).toBe(1);
    expect(module.getSnapshot().statusFilter).toBe("ALL");
    expect(module.getSnapshot().planFilterId).toBe("");
    expect(module.getSnapshot().batchFilterId).toBeNull();
    expect(module.getSnapshot().searchInput).toBe("");
    expect(module.getSnapshot().sortOrder).toBe("newest");
    expect(module.getSnapshot().hasActiveFilters).toBe(false);
    expect(getVouchers).toHaveBeenLastCalledWith(undefined);

    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1);
    expect(transport.getPlans).toHaveBeenCalledTimes(1);
    expect(transport.getRouters).toHaveBeenCalledTimes(1);
    expect(transport.getOnboardingStatus).toHaveBeenCalledTimes(1);
  });

  it("handles stock-by-plan toggle, batch view-codes drill-down, batch-filter clear, and bounded pagination", async () => {
    const getVouchers = vi
      .fn()
      .mockResolvedValue(
        makeVoucherList({
          pagination: { page: 1, limit: 50, total: 100, pages: 2 },
        })
      );
    const { module, transport } = createHarness({ getVouchers });
    await module.loadInitial();

    module.setActiveTab("batches");
    await module.toggleStockPlanFilter("plan-1");
    expect(module.getSnapshot().activeTab).toBe("all");
    expect(module.getSnapshot().planFilterId).toBe("plan-1");
    expect(module.getSnapshot().page).toBe(1);
    expect(getVouchers).toHaveBeenLastCalledWith({ planId: "plan-1" });

    await module.toggleStockPlanFilter("plan-1");
    expect(module.getSnapshot().planFilterId).toBe("");
    expect(module.getSnapshot().hasActiveFilters).toBe(false);

    module.setActiveTab("batches");
    await module.viewBatchCodes("batch-9");
    expect(module.getSnapshot().activeTab).toBe("all");
    expect(module.getSnapshot().batchFilterId).toBe("batch-9");
    expect(module.getSnapshot().hasActiveFilters).toBe(true);
    expect(getVouchers).toHaveBeenLastCalledWith({ batchId: "batch-9" });

    await module.clearBatchFilter();
    expect(module.getSnapshot().batchFilterId).toBeNull();
    expect(module.getSnapshot().hasActiveFilters).toBe(false);

    const callsBeforeBounds = getVouchers.mock.calls.length;
    await module.setPage(0);
    expect(module.getSnapshot().page).toBe(1);
    expect(getVouchers).toHaveBeenCalledTimes(callsBeforeBounds);

    await module.setPage(99);
    expect(module.getSnapshot().page).toBe(2);
    expect(getVouchers).toHaveBeenLastCalledWith({ page: 2 });

    expect(transport.getVoucherBatches).toHaveBeenCalledTimes(1);
  });

  it("discards stale out-of-order voucher-list responses using a monotonic request ID", async () => {
    let resolveSlow!: (value: VoucherListResponse) => void;
    let resolveFast!: (value: VoucherListResponse) => void;
    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(
        makeVoucherList({ vouchers: [makeVoucher({ code: "INIT" })] })
      )
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveSlow = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<VoucherListResponse>((resolve) => {
            resolveFast = resolve;
          })
      );

    const { module } = createHarness({ getVouchers });
    await module.loadInitial();

    const slowSearch = module.setSearchInput("OLD");
    const fastSearch = module.setSearchInput("NEW");

    resolveFast(makeVoucherList({ vouchers: [makeVoucher({ code: "NEW1" })] }));
    await fastSearch;
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(["NEW1"]);

    resolveSlow(makeVoucherList({ vouchers: [makeVoucher({ code: "OLD1" })] }));
    await slowSearch;
    expect(module.getSnapshot().vouchers.map((v) => v.code)).toEqual(["NEW1"]);
  });

  it("stops listener notifications and state mutations from in-flight requests after dispose()", async () => {
    let resolveLoad!: (value: VoucherListResponse) => void;
    const getVouchers = vi.fn().mockImplementationOnce(
      () =>
        new Promise<VoucherListResponse>((resolve) => {
          resolveLoad = resolve;
        })
    );

    const { module } = createHarness({ getVouchers });
    const listener = vi.fn();
    module.subscribe(listener);

    const loadPromise = module.loadInitial();
    const callsBeforeDispose = listener.mock.calls.length;

    module.dispose();
    resolveLoad(makeVoucherList({ vouchers: [makeVoucher({ code: "LATE" })] }));
    await loadPromise;

    expect(listener).toHaveBeenCalledTimes(callsBeforeDispose);
    expect(module.getSnapshot().vouchers).toEqual([]);
    expect(module.getSnapshot().loading).toBe(true);
  });

  it("opens/closes generate wizard, generates batch, resets page to 1, refreshes vouchers & batches, and dismisses banner", async () => {
    const generated: GeneratedVoucherBatchResponse = {
      batch: {
        id: "batch-2",
        operatorId: "op-1",
        planId: "plan-1",
        routerId: "router-1",
        quantity: 2,
        expiresAt: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        plan: {
          id: "plan-1",
          name: "1 Hour",
          price: 500,
          duration: 60,
          dataLimit: "Unlimited",
          speedLimit: "10Mbps",
        },
        router: { id: "router-1", name: "Main Router", location: "Lobby" },
      },
      vouchers: [
        makeVoucher({ id: "v-10", code: "NEW1", batchId: "batch-2" }),
        makeVoucher({ id: "v-11", code: "NEW2", batchId: "batch-2" }),
      ],
    };

    const generateVoucherBatch = vi.fn().mockResolvedValue(generated);
    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(
        makeVoucherList({
          pagination: { page: 1, limit: 50, total: 100, pages: 2 },
        })
      )
      .mockResolvedValueOnce(
        makeVoucherList({
          pagination: { page: 2, limit: 50, total: 100, pages: 2 },
        })
      )
      .mockResolvedValueOnce(makeVoucherList({ vouchers: generated.vouchers }));
    const getVoucherBatches = vi
      .fn()
      .mockResolvedValueOnce([makeBatch()])
      .mockResolvedValueOnce([makeBatch(), makeBatch({ id: "batch-2" })]);
    const getPlans = vi.fn().mockResolvedValue([makePlan()]);
    const getRouters = vi.fn().mockResolvedValue([makeRouter()]);

    const { module, notices } = createHarness({
      generateVoucherBatch,
      getVouchers,
      getVoucherBatches,
      getPlans,
      getRouters,
    });

    await module.loadInitial();
    await module.setPage(2);
    expect(module.getSnapshot().page).toBe(2);

    module.openWizard();
    expect(module.getSnapshot().wizardOpen).toBe(true);

    await module.generateBatch({
      planId: "plan-1",
      routerId: "router-1",
      quantity: 2,
    });

    expect(generateVoucherBatch).toHaveBeenCalledWith({
      planId: "plan-1",
      routerId: "router-1",
      quantity: 2,
    });
    const snap = module.getSnapshot();
    expect(snap.wizardOpen).toBe(false);
    expect(snap.generating).toBe(false);
    expect(snap.page).toBe(1);
    expect(snap.lastGenerated).toEqual(generated);
    expect(snap.vouchers).toEqual(generated.vouchers);
    expect(snap.batches).toHaveLength(2);
    expect(notices).toEqual([
      { level: "success", message: "Generated 2 vouchers" },
    ]);
    expect(getVouchers).toHaveBeenCalledTimes(3);
    expect(getVoucherBatches).toHaveBeenCalledTimes(2);
    expect(getPlans).toHaveBeenCalledTimes(1);
    expect(getRouters).toHaveBeenCalledTimes(1);

    module.dismissLastGenerated();
    expect(module.getSnapshot().lastGenerated).toBeNull();
  });

  it("keeps wizard open and emits error notification when batch generation fails", async () => {
    const generateVoucherBatch = vi
      .fn()
      .mockRejectedValue(new Error("Quota exceeded"));
    const { module, notices } = createHarness({ generateVoucherBatch });

    await module.loadInitial();
    module.openWizard();
    await module.generateBatch({ planId: "plan-1", quantity: 5 });

    expect(module.getSnapshot().wizardOpen).toBe(true);
    expect(module.getSnapshot().generating).toBe(false);
    expect(module.getSnapshot().lastGenerated).toBeNull();
    expect(notices).toEqual([{ level: "error", message: "Quota exceeded" }]);
  });

  it("manages voucher selection, derived subsets, select-all, clear, and reload pruning", async () => {
    const v1 = makeVoucher({
      id: "v-1",
      code: "C1",
      status: "UNUSED",
      effectiveStatus: "UNUSED",
    });
    const v2 = makeVoucher({
      id: "v-2",
      code: "C2",
      status: "UNUSED",
      effectiveStatus: "EXPIRED",
    });
    const v3 = makeVoucher({
      id: "v-3",
      code: "C3",
      status: "REDEEMED",
      effectiveStatus: "REDEEMED",
    });

    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [v1, v2, v3] }))
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [v2] }));

    const { module } = createHarness({ getVouchers });
    await module.loadInitial();

    module.toggleSelectVoucher("v-1");
    module.toggleSelectVoucher("v-2");
    module.toggleSelectVoucher("v-3");

    let snap = module.getSnapshot();
    expect(snap.selectedIds).toEqual(["v-1", "v-2", "v-3"]);
    expect(snap.allVisibleSelected).toBe(true);
    expect(snap.selectedVouchers.map((v) => v.id)).toEqual([
      "v-1",
      "v-2",
      "v-3",
    ]);
    expect(snap.selectedUnusedVouchers.map((v) => v.id)).toEqual([
      "v-1",
      "v-2",
    ]);
    expect(snap.selectedPrintableVouchers.map((v) => v.id)).toEqual(["v-1"]);

    module.toggleSelectAll();
    expect(module.getSnapshot().selectedIds).toEqual([]);
    expect(module.getSnapshot().allVisibleSelected).toBe(false);

    module.toggleSelectAll();
    expect(module.getSnapshot().selectedIds).toEqual(["v-1", "v-2", "v-3"]);

    await module.setStatusFilter("EXPIRED");
    snap = module.getSnapshot();
    expect(snap.selectedIds).toEqual(["v-2"]);
    expect(snap.selectedVouchers.map((v) => v.id)).toEqual(["v-2"]);
    expect(snap.allVisibleSelected).toBe(true);

    module.toggleSelectVoucher("v-2");
    expect(module.getSnapshot().selectedIds).toEqual([]);

    module.toggleSelectAll();
    expect(module.getSnapshot().selectedIds).toEqual(["v-2"]);
    module.clearSelection();
    expect(module.getSnapshot().selectedIds).toEqual([]);
  });

  it("copies single code, row share message, generated batch share message, bulk codes, and homogeneous/mixed bulk share messages", async () => {
    const v1 = makeVoucher({
      id: "v-1",
      code: "CODE1",
      plan: {
        id: "p-1",
        name: "1 Hour",
        price: 500,
        duration: 60,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
      },
      router: { id: "r-1", name: "Lobby Router", location: "Lobby" },
    });
    const v2 = makeVoucher({
      id: "v-2",
      code: "CODE2",
      plan: {
        id: "p-1",
        name: "1 Hour",
        price: 500,
        duration: 60,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
      },
      router: { id: "r-1", name: "Lobby Router", location: "Lobby" },
    });
    const v3 = makeVoucher({
      id: "v-3",
      code: "CODE3",
      plan: {
        id: "p-2",
        name: "1 Day",
        price: 1500,
        duration: 1440,
        dataLimit: "Unlimited",
        speedLimit: "20Mbps",
      },
      router: { id: "r-2", name: "Patio Router", location: "Patio" },
    });

    const generated: GeneratedVoucherBatchResponse = {
      batch: {
        id: "batch-2",
        operatorId: "op-1",
        planId: "p-1",
        routerId: "r-1",
        quantity: 2,
        expiresAt: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        plan: {
          id: "p-1",
          name: "1 Hour",
          price: 500,
          duration: 60,
          dataLimit: "Unlimited",
          speedLimit: "10Mbps",
        },
        router: { id: "r-1", name: "Lobby Router", location: "Lobby" },
      },
      vouchers: [v1, v2],
    };

    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [v1, v2, v3] }))
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [v1, v2, v3] }));
    const generateVoucherBatch = vi.fn().mockResolvedValue(generated);

    const { module, clipboard, notices } = createHarness({
      getVouchers,
      generateVoucherBatch,
    });
    await module.loadInitial();

    await module.copyVoucherCode(v1);
    expect(clipboard.writeText).toHaveBeenLastCalledWith("CODE1");

    await module.copyRowShareMessage(v1);
    expect(clipboard.writeText).toHaveBeenLastCalledWith(
      "WiFi Voucher (1 Hour · Lobby Router):\nCODE1"
    );

    await module.generateBatch({ planId: "p-1", routerId: "r-1", quantity: 2 });
    await module.copyGeneratedShareMessage();
    expect(clipboard.writeText).toHaveBeenLastCalledWith(
      "WiFi Vouchers (1 Hour · Lobby Router, 2 codes):\nCODE1\nCODE2"
    );

    module.toggleSelectVoucher("v-1");
    module.toggleSelectVoucher("v-2");
    await module.copySelectedCodes();
    expect(clipboard.writeText).toHaveBeenLastCalledWith("CODE1\nCODE2");

    await module.copySelectedShareMessage();
    expect(clipboard.writeText).toHaveBeenLastCalledWith(
      "WiFi Vouchers (1 Hour · Lobby Router, 2 codes):\nCODE1\nCODE2"
    );

    module.toggleSelectVoucher("v-3");
    await module.copySelectedShareMessage();
    expect(clipboard.writeText).toHaveBeenLastCalledWith(
      "WiFi Vouchers (3 codes):\nCODE1 (1 Hour · Lobby Router)\nCODE2 (1 Hour · Lobby Router)\nCODE3 (1 Day · Patio Router)"
    );

    expect(notices).toEqual([
      { level: "success", message: "Copied CODE1" },
      { level: "success", message: "Copied message for CODE1" },
      { level: "success", message: "Generated 2 vouchers" },
      { level: "success", message: "Voucher message copied to clipboard" },
      { level: "success", message: "Copied 2 codes" },
      { level: "success", message: "Selected voucher message copied" },
      { level: "success", message: "Selected voucher message copied" },
    ]);
  });

  it("emits error notification when clipboard access is unavailable", async () => {
    const v1 = makeVoucher({ id: "v-1", code: "CODE1" });
    const { module, clipboard, notices } = createHarness({
      getVouchers: vi
        .fn()
        .mockResolvedValue(makeVoucherList({ vouchers: [v1] })),
    });
    vi.mocked(clipboard.writeText).mockRejectedValueOnce(
      new Error("NotAllowedError")
    );

    await module.loadInitial();
    await module.copyVoucherCode(v1);

    expect(notices).toEqual([
      { level: "error", message: "Clipboard access unavailable" },
    ]);
  });

  it("handles single, bulk, and batch delete confirmations and clears batchFilterId on batchDeleted", async () => {
    const v1 = makeVoucher({
      id: "v-1",
      code: "DEL1",
      status: "UNUSED",
      effectiveStatus: "UNUSED",
    });
    const v2 = makeVoucher({
      id: "v-2",
      code: "DEL2",
      status: "UNUSED",
      effectiveStatus: "UNUSED",
    });
    const v3 = makeVoucher({
      id: "v-3",
      code: "USED3",
      status: "REDEEMED",
      effectiveStatus: "REDEEMED",
    });
    const batch = makeBatch({ id: "batch-1" });

    const getVouchers = vi
      .fn()
      .mockResolvedValue(makeVoucherList({ vouchers: [v1, v2, v3] }));
    const getVoucherBatches = vi.fn().mockResolvedValue([batch]);
    const deleteVoucher = vi
      .fn()
      .mockResolvedValue({ deletedCount: 1, deletedBatchIds: [] });
    const bulkDeleteVouchers = vi
      .fn()
      .mockResolvedValue({ deletedCount: 1, deletedBatchIds: [] });
    const deleteUnusedBatchVouchers = vi
      .fn()
      .mockResolvedValue({
        deletedCount: 2,
        remainingCount: 0,
        batchDeleted: true,
      });

    const { module, notices } = createHarness({
      getVouchers,
      getVoucherBatches,
      deleteVoucher,
      bulkDeleteVouchers,
      deleteUnusedBatchVouchers,
    });

    await module.loadInitial();
    module.toggleSelectVoucher("v-1");
    module.toggleSelectVoucher("v-2");

    module.requestDeleteVoucher(v1);
    expect(module.getSnapshot().confirmDelete).toEqual({
      kind: "single",
      voucher: v1,
    });
    module.cancelDelete();
    expect(module.getSnapshot().confirmDelete).toBeNull();

    module.requestDeleteVoucher(v1);
    await module.confirmDeleteAction();
    expect(deleteVoucher).toHaveBeenCalledWith("v-1");
    expect(module.getSnapshot().confirmDelete).toBeNull();
    expect(module.getSnapshot().deleting).toBe(false);
    expect(module.getSnapshot().selectedIds).toEqual(["v-2"]);

    module.toggleSelectVoucher("v-3");
    module.requestBulkDelete();
    expect(module.getSnapshot().confirmDelete).toEqual({
      kind: "bulk",
      vouchers: [v2],
    });
    await module.confirmDeleteAction();
    expect(bulkDeleteVouchers).toHaveBeenCalledWith(["v-2"]);
    expect(module.getSnapshot().selectedIds).toEqual([]);
    expect(module.getSnapshot().confirmDelete).toBeNull();

    await module.viewBatchCodes("batch-1");
    expect(module.getSnapshot().batchFilterId).toBe("batch-1");

    module.requestDeleteBatchUnused(batch);
    expect(module.getSnapshot().confirmDelete).toEqual({
      kind: "batch",
      batch,
    });
    await module.confirmDeleteAction();
    expect(deleteUnusedBatchVouchers).toHaveBeenCalledWith("batch-1");
    expect(module.getSnapshot().batchFilterId).toBeNull();
    expect(module.getSnapshot().confirmDelete).toBeNull();

    expect(notices).toEqual([
      { level: "success", message: "Deleted voucher DEL1" },
      { level: "success", message: "Deleted 1 unused voucher" },
      { level: "success", message: "Deleted 2 unused vouchers" },
    ]);
    expect(getVoucherBatches).toHaveBeenCalledTimes(4);
  });

  it("resets deleting flag and emits error notification when delete fails", async () => {
    const v1 = makeVoucher({ id: "v-1", code: "DEL1" });
    const deleteVoucher = vi
      .fn()
      .mockRejectedValue(new Error("Voucher already redeemed"));
    const { module, notices } = createHarness({
      getVouchers: vi
        .fn()
        .mockResolvedValue(makeVoucherList({ vouchers: [v1] })),
      deleteVoucher,
    });

    await module.loadInitial();
    module.requestDeleteVoucher(v1);
    await module.confirmDeleteAction();

    expect(module.getSnapshot().deleting).toBe(false);
    expect(module.getSnapshot().confirmDelete).toEqual({
      kind: "single",
      voucher: v1,
    });
    expect(notices).toEqual([
      { level: "error", message: "Voucher already redeemed" },
    ]);
  });

  it("manages Single QR modal and Print Studio flows for generated batch, selected unused guard, and batch unused fetch", async () => {
    const vUnused = makeVoucher({
      id: "v-1",
      code: "U1",
      status: "UNUSED",
      effectiveStatus: "UNUSED",
    });
    const vExpired = makeVoucher({
      id: "v-2",
      code: "E1",
      status: "UNUSED",
      effectiveStatus: "EXPIRED",
    });
    const batch = makeBatch({
      id: "batch-9",
      plan: {
        id: "p-1",
        name: "1 Hour",
        price: 500,
        duration: 60,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
      },
    });
    const generated: GeneratedVoucherBatchResponse = {
      batch: {
        id: "batch-2",
        operatorId: "op-1",
        planId: "plan-1",
        routerId: "router-1",
        quantity: 1,
        expiresAt: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        plan: {
          id: "plan-1",
          name: "1 Hour",
          price: 500,
          duration: 60,
          dataLimit: "Unlimited",
          speedLimit: "10Mbps",
        },
        router: { id: "router-1", name: "Main Router", location: "Lobby" },
      },
      vouchers: [vUnused],
    };

    const getVouchers = vi
      .fn()
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [vUnused, vExpired] }))
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [vUnused, vExpired] }))
      .mockResolvedValueOnce(makeVoucherList({ vouchers: [vUnused, vExpired] }))
      .mockRejectedValueOnce(new Error("Batch fetch failed"));
    const generateVoucherBatch = vi.fn().mockResolvedValue(generated);

    const { module, notices } = createHarness({
      getVouchers,
      generateVoucherBatch,
    });
    await module.loadInitial();

    module.openQrModal(vUnused);
    expect(module.getSnapshot().qrVoucher).toEqual(vUnused);
    module.closeQrModal();
    expect(module.getSnapshot().qrVoucher).toBeNull();

    module.toggleSelectVoucher("v-2");
    module.openPrintSelected();
    expect(module.getSnapshot().printStudioState).toBeNull();
    expect(notices).toEqual([
      {
        level: "error",
        message: "Select at least one unused voucher to print",
      },
    ]);

    module.toggleSelectVoucher("v-1");
    module.openPrintSelected();
    expect(module.getSnapshot().printStudioState).toEqual({
      vouchers: [vUnused],
      title: "Selected vouchers",
    });
    module.closePrintStudio();
    expect(module.getSnapshot().printStudioState).toBeNull();

    await module.generateBatch({ planId: "plan-1", quantity: 1 });
    module.openPrintGenerated();
    expect(module.getSnapshot().printStudioState).toEqual({
      vouchers: [vUnused],
      title: "1 Hour",
    });
    module.closePrintStudio();

    await module.openPrintBatchUnused(batch);
    expect(getVouchers).toHaveBeenLastCalledWith({
      batchId: "batch-9",
      status: "UNUSED",
      limit: 1000,
    });
    expect(module.getSnapshot().printingBatchId).toBeNull();
    expect(module.getSnapshot().printStudioState).toEqual({
      vouchers: [vUnused],
      title: "1 Hour",
    });
    module.closePrintStudio();

    await module.openPrintBatchUnused(batch);
    expect(module.getSnapshot().printingBatchId).toBeNull();
    expect(module.getSnapshot().printStudioState).toBeNull();
    expect(notices[notices.length - 1]).toEqual({
      level: "error",
      message: "Batch fetch failed",
    });
  });

  it("loads successfully when getOnboardingStatus is omitted from transport", async () => {
    const { module, notices } = createHarness({
      getOnboardingStatus: undefined,
    });

    await module.loadInitial();

    const snap = module.getSnapshot();
    expect(snap.loading).toBe(false);
    expect(snap.errorMessage).toBeNull();
    expect(snap.resolvedOperatorSlug).toBeUndefined();
    expect(snap.vouchers).toHaveLength(1);
    expect(notices).toEqual([]);
  });
});
