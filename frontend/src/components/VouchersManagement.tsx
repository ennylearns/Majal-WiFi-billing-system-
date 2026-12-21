import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  RefreshCw,
  Copy,
  Printer,
  QrCode,
  Ticket,
  Layers,
  X,
  Loader2,
  CheckCircle2,
  Search,
  Trash2,
  MessageSquare,
  ExternalLink,
} from "lucide-react";
import toast from "react-hot-toast";
import { useRuntime } from "../runtime";
import { getErrorMessage } from "../modules/http";
import type {
  GeneratedVoucherBatchResponse,
  GenerateVoucherBatchPayload,
  Plan,
  Router,
  Voucher,
  VoucherBatch,
  VoucherEffectiveStatus,
  VoucherStockByPlanItem,
  VoucherSummaryKPIs,
} from "../types";
import VoucherQrModal from "./VoucherQrModal";
import VoucherPrintStudioModal from "./VoucherPrintStudioModal";
import VoucherStockByPlan from "./VoucherStockByPlan";
import VoucherBatchesGrid from "./VoucherBatchesGrid";
import VoucherGenerateModal from "./VoucherGenerateModal";
import VoucherDeleteConfirmModal, {
  type DeleteConfirmationState,
} from "./VoucherDeleteConfirmModal";
import { formatVoucherPrice } from "./voucherQrUrl";

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

type ActiveTab = "all" | "batches";
type StatusFilter = "ALL" | "UNUSED" | "USED" | "EXPIRED";
type SortOrder = "newest" | "oldest" | "code_asc";

const STATUS_PILLS: Array<{ value: StatusFilter; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "UNUSED", label: "Unused" },
  { value: "USED", label: "Used" },
  { value: "EXPIRED", label: "Expired" },
];

const EMPTY_SUMMARY: VoucherSummaryKPIs = {
  totalGenerated: 0,
  totalBatches: 0,
  unusedCount: 0,
  unusedValue: 0,
  redeemedCount: 0,
  redeemedPercentage: 0,
  soldValue: 0,
};

const EMPTY_PAGINATION = {
  page: 1,
  limit: 50,
  total: 0,
  pages: 1,
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildShareMessage(
  planName: string,
  routerName: string,
  vouchers: Voucher[]
): string {
  const header =
    vouchers.length === 1
      ? `WiFi Voucher (${planName} · ${routerName}):`
      : `WiFi Vouchers (${planName} · ${routerName}, ${vouchers.length} codes):`;
  const codes = vouchers.map((v) => v.code).join("\n");
  return `${header}\n${codes}`;
}

function buildBulkShareMessage(vouchers: Voucher[]): string {
  if (vouchers.length === 0) return "";
  const firstPlan = vouchers[0].plan?.name ?? "WiFi";
  const firstRouter = vouchers[0].router?.name ?? "Hotspot";
  const allSame = vouchers.every(
    (v) =>
      (v.plan?.name ?? "WiFi") === firstPlan &&
      (v.router?.name ?? "Hotspot") === firstRouter
  );
  if (allSame) {
    return buildShareMessage(firstPlan, firstRouter, vouchers);
  }
  const lines = vouchers.map(
    (v) =>
      `${v.code} (${v.plan?.name ?? "WiFi"}${v.router?.name ? ` · ${v.router.name}` : ""})`
  );
  return `WiFi Vouchers (${vouchers.length} codes):\n${lines.join("\n")}`;
}

function StatusBadge({ status }: { status: VoucherEffectiveStatus }) {
  if (status === "UNUSED") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-admin-accent-bg text-admin-accent-on border border-admin-accent/40">
        Unused
      </span>
    );
  }
  if (status === "REDEEMED") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-admin-control text-admin-text border border-admin-border-strong">
        Redeemed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-admin-warning-bg text-admin-warning border border-admin-warning/30">
      Expired
    </span>
  );
}

interface VouchersManagementProps {
  onPrintBatch?: (result: GeneratedVoucherBatchResponse) => void;
  onPrintVouchers?: (vouchers: Voucher[]) => void;
  operatorName?: string;
  operatorSlug?: string;
}

const VouchersManagement: React.FC<VouchersManagementProps> = ({
  onPrintBatch,
  onPrintVouchers,
  operatorName,
  operatorSlug,
}) => {
  const { adminAuth, adminEndpoints } = useRuntime();

  const [activeTab, setActiveTab] = useState<ActiveTab>("all");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [summary, setSummary] = useState<VoucherSummaryKPIs>(EMPTY_SUMMARY);
  const [stockByPlan, setStockByPlan] = useState<VoucherStockByPlanItem[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGINATION);
  const [page, setPage] = useState(1);
  const [batches, setBatches] = useState<VoucherBatch[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [routers, setRouters] = useState<Router[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [planFilterId, setPlanFilterId] = useState("");
  const [batchFilterId, setBatchFilterId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [searchInput, setSearchInput] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [lastGenerated, setLastGenerated] =
    useState<GeneratedVoucherBatchResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] =
    useState<DeleteConfirmationState | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [fetchedOperatorSlug, setFetchedOperatorSlug] = useState<
    string | undefined
  >(undefined);
  const [qrVoucher, setQrVoucher] = useState<Voucher | null>(null);
  const [printStudioState, setPrintStudioState] = useState<{
    vouchers: Voucher[];
    title?: string;
  } | null>(null);
  const [printingBatchId, setPrintingBatchId] = useState<string | null>(null);

  const resolvedOperatorName =
    operatorName?.trim() ||
    adminAuth.getSnapshot().user?.operatorName?.trim() ||
    "MAJAL WiFi";
  const resolvedOperatorSlug = operatorSlug?.trim() || fetchedOperatorSlug;

  const activePlans = useMemo(
    () => plans.filter((plan) => plan.isActive),
    [plans]
  );
  const activeRouters = useMemo(
    () => routers.filter((router) => router.isActive),
    [routers]
  );

  const loadData = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        setErrorMessage(null);
        const queryParams: {
          status?: string;
          planId?: string;
          batchId?: string;
          search?: string;
          sort?: string;
          page?: number;
        } = {};
        if (statusFilter !== "ALL") {
          queryParams.status = statusFilter;
        }
        if (planFilterId) {
          queryParams.planId = planFilterId;
        }
        if (batchFilterId) {
          queryParams.batchId = batchFilterId;
        }
        if (searchInput.trim() !== "") {
          queryParams.search = searchInput.trim();
        }
        if (sortOrder !== "newest") {
          queryParams.sort = sortOrder;
        }
        if (page > 1) {
          queryParams.page = page;
        }
        const [vouchersRes, batchesRes, plansRes, routersRes, onboardingRes] =
          await Promise.all([
            adminEndpoints.getVouchers(
              Object.keys(queryParams).length > 0 ? queryParams : undefined
            ),
            adminEndpoints.getVoucherBatches(),
            adminEndpoints.getPlans(),
            adminEndpoints.getRouters(),
            adminEndpoints.getOnboardingStatus?.().catch(() => null) ??
              Promise.resolve(null),
          ]);
        setVouchers(vouchersRes.vouchers);
        setPagination(vouchersRes.pagination ?? EMPTY_PAGINATION);
        setSelectedIds((prev) => {
          const validIds = new Set(vouchersRes.vouchers.map((v) => v.id));
          return prev.filter((id) => validIds.has(id));
        });
        setSummary(vouchersRes.summary ?? EMPTY_SUMMARY);
        setStockByPlan(vouchersRes.stockByPlan ?? []);
        setBatches(batchesRes);
        setPlans(plansRes);
        setRouters(routersRes);
        if (onboardingRes?.operatorSlug) {
          setFetchedOperatorSlug(onboardingRes.operatorSlug);
        }
      } catch (error: unknown) {
        const message = getErrorMessage(error, "Failed to load vouchers");
        setErrorMessage(message);
        toast.error(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      adminEndpoints,
      statusFilter,
      planFilterId,
      batchFilterId,
      searchInput,
      sortOrder,
      page,
    ]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleGenerate = async (payload: GenerateVoucherBatchPayload) => {
    try {
      setGenerating(true);
      const result = await adminEndpoints.generateVoucherBatch(payload);
      setLastGenerated(result);
      setWizardOpen(false);
      setPage(1);
      toast.success(
        `Generated ${result.vouchers.length} voucher${result.vouchers.length === 1 ? "" : "s"}`
      );
      await loadData(true);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to generate voucher batch"));
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch {
      toast.error("Clipboard access unavailable");
    }
  };

  const handleCopyGeneratedMessage = async () => {
    if (!lastGenerated) return;
    const message = buildShareMessage(
      lastGenerated.batch.plan.name,
      lastGenerated.batch.router.name,
      lastGenerated.vouchers
    );
    await copyText(message, "Voucher message copied to clipboard");
  };

  const openPrintStudio = (targetVouchers: Voucher[], title?: string) => {
    setPrintStudioState({ vouchers: targetVouchers, title });
  };

  const handlePrintGenerated = () => {
    if (!lastGenerated) return;
    if (onPrintBatch) {
      onPrintBatch(lastGenerated);
      return;
    }
    openPrintStudio(lastGenerated.vouchers, lastGenerated.batch.plan.name);
  };

  const handlePrintBatchUnused = async (batch: VoucherBatch) => {
    try {
      setPrintingBatchId(batch.id);
      const response = await adminEndpoints.getVouchers({
        batchId: batch.id,
        status: "UNUSED",
        limit: 1000,
      });
      const unused = response.vouchers.filter(
        (voucher) => voucher.effectiveStatus === "UNUSED"
      );
      openPrintStudio(unused, batch.plan?.name);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to load batch vouchers"));
    } finally {
      setPrintingBatchId(null);
    }
  };

  const handleStatusFilterChange = (nextStatus: StatusFilter) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handlePlanFilterChange = (nextPlanId: string) => {
    setPlanFilterId(nextPlanId);
    setPage(1);
  };

  const handleSortOrderChange = (nextSort: SortOrder) => {
    setSortOrder(nextSort);
    setPage(1);
  };

  const handleSearchInputChange = (nextSearch: string) => {
    setSearchInput(nextSearch);
    setPage(1);
  };

  const handleViewBatchCodes = (batchId: string) => {
    setBatchFilterId(batchId);
    setPage(1);
    setActiveTab("all");
  };

  const clearBatchFilter = () => {
    setBatchFilterId(null);
    setPage(1);
  };

  const handleStockPlanClick = (targetPlanId: string) => {
    setPlanFilterId((prev) => (prev === targetPlanId ? "" : targetPlanId));
    setPage(1);
    setActiveTab("all");
  };

  const hasActiveFilters = Boolean(
    statusFilter !== "ALL" ||
    planFilterId ||
    batchFilterId ||
    searchInput.trim() !== ""
  );

  const clearAllFilters = () => {
    setStatusFilter("ALL");
    setPlanFilterId("");
    setBatchFilterId(null);
    setSearchInput("");
    setSortOrder("newest");
    setPage(1);
  };

  const selectedVouchers = useMemo(() => {
    const idSet = new Set(selectedIds);
    return vouchers.filter((v) => idSet.has(v.id));
  }, [vouchers, selectedIds]);

  const selectedUnusedVouchers = useMemo(
    () => selectedVouchers.filter((v) => v.status !== "REDEEMED"),
    [selectedVouchers]
  );

  const selectedPrintableVouchers = useMemo(
    () => selectedVouchers.filter((v) => v.effectiveStatus === "UNUSED"),
    [selectedVouchers]
  );

  const allVisibleSelected =
    vouchers.length > 0 && selectedIds.length === vouchers.length;

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(vouchers.map((v) => v.id));
    }
  };

  const toggleSelectVoucher = (voucherId: string) => {
    setSelectedIds((prev) =>
      prev.includes(voucherId)
        ? prev.filter((id) => id !== voucherId)
        : [...prev, voucherId]
    );
  };

  const handleCopyRowMessage = async (voucher: Voucher) => {
    const message = buildShareMessage(
      voucher.plan?.name ?? "WiFi",
      voucher.router?.name ?? "Hotspot",
      [voucher]
    );
    await copyText(message, `Copied message for ${voucher.code}`);
  };

  const handleBulkCopyCodes = async () => {
    if (selectedVouchers.length === 0) return;
    await copyText(
      selectedVouchers.map((v) => v.code).join("\n"),
      `Copied ${selectedVouchers.length} code${selectedVouchers.length === 1 ? "" : "s"}`
    );
  };

  const handleBulkCopyMessage = async () => {
    if (selectedVouchers.length === 0) return;
    await copyText(
      buildBulkShareMessage(selectedVouchers),
      "Selected voucher message copied"
    );
  };

  const handleBulkPrint = () => {
    if (selectedVouchers.length === 0) return;
    if (onPrintVouchers) {
      onPrintVouchers(selectedVouchers);
      return;
    }
    if (selectedPrintableVouchers.length === 0) {
      toast.error("Select at least one unused voucher to print");
      return;
    }
    openPrintStudio(selectedPrintableVouchers, "Selected vouchers");
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      setDeleting(true);
      if (confirmDelete.kind === "single") {
        await adminEndpoints.deleteVoucher(confirmDelete.voucher.id);
        setSelectedIds((prev) =>
          prev.filter((id) => id !== confirmDelete.voucher.id)
        );
        toast.success(`Deleted voucher ${confirmDelete.voucher.code}`);
      } else if (confirmDelete.kind === "bulk") {
        const ids = confirmDelete.vouchers.map((v) => v.id);
        const result = await adminEndpoints.bulkDeleteVouchers(ids);
        setSelectedIds([]);
        toast.success(
          `Deleted ${result.deletedCount} unused voucher${result.deletedCount === 1 ? "" : "s"}`
        );
      } else {
        const result = await adminEndpoints.deleteUnusedBatchVouchers(
          confirmDelete.batch.id
        );
        if (batchFilterId === confirmDelete.batch.id && result.batchDeleted) {
          setBatchFilterId(null);
        }
        toast.success(
          `Deleted ${result.deletedCount} unused voucher${result.deletedCount === 1 ? "" : "s"}`
        );
      }
      setConfirmDelete(null);
      await loadData(true);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to delete voucher"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-admin-text">
            Vouchers
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Generate and manage prepaid 4-character WiFi access codes.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            <span>Generate vouchers</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`${ELEVATED_CARD} p-5`}>
          <p className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Generated
          </p>
          <p className="mt-2 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-admin-text tabular-nums">
            {summary.totalGenerated.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-admin-text-muted tabular-nums">
            {summary.totalBatches}{" "}
            {summary.totalBatches === 1 ? "batch" : "batches"}
          </p>
        </div>

        <div className={`${ELEVATED_CARD} p-5`}>
          <p className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Ready to sell
          </p>
          <p className="mt-2 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-admin-text tabular-nums">
            {formatVoucherPrice(summary.unusedValue)}
          </p>
          <p className="mt-1.5 text-xs text-admin-text-muted tabular-nums">
            {summary.unusedCount.toLocaleString()} unused
          </p>
        </div>

        <div className={`${ELEVATED_CARD} p-5`}>
          <p className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Redeemed
          </p>
          <p className="mt-2 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-admin-text tabular-nums">
            {summary.redeemedPercentage}%
          </p>
          <p className="mt-1.5 text-xs text-admin-text-muted tabular-nums">
            {summary.redeemedCount.toLocaleString()} redeemed
          </p>
        </div>

        <div className={`${ELEVATED_CARD} p-5`}>
          <p className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Sold through vouchers
          </p>
          <p className="mt-2 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-admin-text tabular-nums">
            {formatVoucherPrice(summary.soldValue)}
          </p>
          <p className="mt-1.5 text-xs text-admin-text-muted">
            Tracked separately from online payments
          </p>
        </div>
      </div>

      <VoucherStockByPlan
        stockByPlan={stockByPlan}
        planFilterId={planFilterId}
        onSelectPlan={handleStockPlanClick}
        onClearPlanFilter={() => handlePlanFilterChange("")}
      />

      {lastGenerated && (
        <div
          role="status"
          className={`${ELEVATED_CARD} p-4 border-admin-accent/40 flex flex-col md:flex-row md:items-center justify-between gap-4`}
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-admin-accent shrink-0 mt-0.5" />
            <div>
              <p className="text-[13px] font-medium text-admin-text">
                Generated {lastGenerated.vouchers.length} voucher
                {lastGenerated.vouchers.length === 1 ? "" : "s"} for{" "}
                {lastGenerated.batch.plan.name}
              </p>
              <p className="text-xs text-admin-text-muted mt-0.5">
                Router: {lastGenerated.batch.router.name} ·{" "}
                {lastGenerated.vouchers
                  .slice(0, 6)
                  .map((v) => v.code)
                  .join(", ")}
                {lastGenerated.vouchers.length > 6
                  ? ` +${lastGenerated.vouchers.length - 6} more`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrintGenerated}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print now</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyGeneratedMessage()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy as message</span>
            </button>

            <button
              type="button"
              onClick={() => setLastGenerated(null)}
              aria-label="Dismiss banner"
              className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-admin-border pb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control text-[13px] font-medium transition-colors ${
              activeTab === "all"
                ? "bg-admin-surface text-admin-text border border-admin-border-strong"
                : "text-admin-text-muted hover:text-admin-text"
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>All codes</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("batches")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control text-[13px] font-medium transition-colors ${
              activeTab === "batches"
                ? "bg-admin-surface text-admin-text border border-admin-border-strong"
                : "text-admin-text-muted hover:text-admin-text"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batches</span>
            <span className="ml-1 text-[11px] font-mono tabular-nums text-admin-text-muted">
              {batches.length}
            </span>
          </button>
        </div>

        {batchFilterId && activeTab === "all" && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-admin-control border border-admin-border text-xs text-admin-text-secondary">
            <span className="font-mono">
              Batch: {batchFilterId.slice(0, 8)}
            </span>
            <button
              type="button"
              onClick={clearBatchFilter}
              aria-label="Clear batch filter"
              className="text-admin-text-muted hover:text-admin-text"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {activeTab === "all" && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_PILLS.map((pill) => (
              <button
                key={pill.value}
                type="button"
                onClick={() => handleStatusFilterChange(pill.value)}
                className={`px-3 py-1.5 rounded-control text-xs font-medium transition-colors ${
                  statusFilter === pill.value
                    ? "bg-admin-accent text-admin-accent-on"
                    : "bg-admin-control border border-admin-border text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by plan"
              value={planFilterId}
              onChange={(e) => handlePlanFilterChange(e.target.value)}
              className="h-9 px-2.5 rounded-control bg-admin-control border border-admin-border text-xs text-admin-text focus:outline-none focus:border-admin-border-strong"
            >
              <option value="">All plans</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort vouchers"
              value={sortOrder}
              onChange={(e) =>
                handleSortOrderChange(e.target.value as SortOrder)
              }
              className="h-9 px-2.5 rounded-control bg-admin-control border border-admin-border text-xs text-admin-text focus:outline-none focus:border-admin-border-strong"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="code_asc">Code A–Z</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-admin-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder="Search code…"
                className="h-9 pl-8 pr-3 w-40 rounded-control bg-admin-control border border-admin-border text-xs font-mono text-admin-text placeholder:text-admin-text-muted focus:outline-none focus:border-admin-border-strong"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-9 px-2.5 rounded-control bg-admin-control border border-admin-border text-xs text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === "all" && selectedVouchers.length > 0 && (
        <div
          className={`${ELEVATED_CARD} px-4 py-3 border-admin-accent/40 flex flex-wrap items-center justify-between gap-3`}
        >
          <span className="text-xs font-mono text-admin-text tabular-nums">
            {selectedVouchers.length} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleBulkCopyCodes()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy codes</span>
            </button>

            <button
              type="button"
              onClick={() => void handleBulkCopyMessage()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Copy as message</span>
            </button>

            <button
              type="button"
              disabled={
                !onPrintVouchers && selectedPrintableVouchers.length === 0
              }
              onClick={handleBulkPrint}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong disabled:opacity-40"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            <button
              type="button"
              disabled={selectedUnusedVouchers.length === 0}
              onClick={() =>
                setConfirmDelete({
                  kind: "bulk",
                  vouchers: selectedUnusedVouchers,
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs font-medium text-admin-danger hover:border-admin-danger disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete unused</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 rounded-control text-xs font-medium text-admin-text-muted hover:text-admin-text"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div
          className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3`}
        >
          <Loader2 className="w-5 h-5 text-admin-accent animate-spin" />
          <span className="text-xs font-mono uppercase tracking-[0.05em] text-admin-text-muted">
            Loading vouchers…
          </span>
        </div>
      ) : errorMessage ? (
        <div
          className={`${ELEVATED_CARD} p-8 flex flex-col items-center justify-center gap-3 text-center`}
        >
          <p className="text-[13px] text-admin-danger">{errorMessage}</p>
          <button
            type="button"
            onClick={() => void loadData(false)}
            className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong"
          >
            Try again
          </button>
        </div>
      ) : activeTab === "all" ? (
        vouchers.length === 0 ? (
          <div
            className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center text-center gap-3`}
          >
            <Ticket className="w-8 h-8 text-admin-text-muted" />
            <div>
              <p className="text-[14px] font-medium text-admin-text">
                No vouchers yet
              </p>
              <p className="text-[13px] text-admin-text-muted mt-1">
                Generate your first batch of prepaid WiFi codes to sell offline.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>Generate vouchers</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className={`${ELEVATED_CARD} overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                      <th className="pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all vouchers"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          className="rounded border-admin-border bg-admin-control accent-admin-accent"
                        />
                      </th>
                      <th className="px-4 font-medium">Code</th>
                      <th className="px-4 font-medium">Plan</th>
                      <th className="px-4 font-medium">Router</th>
                      <th className="px-4 font-medium">Status</th>
                      <th className="px-4 font-medium">Expires</th>
                      <th className="px-4 font-medium">Created</th>
                      <th className="px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-admin-border text-[13px]">
                    {vouchers.map((voucher) => {
                      const isSelected = selectedIds.includes(voucher.id);
                      return (
                        <tr
                          key={voucher.id}
                          className={`h-12 hover:bg-admin-control/50 transition-colors ${
                            isSelected ? "bg-admin-control/40" : ""
                          }`}
                        >
                          <td className="pl-4 pr-2">
                            <input
                              type="checkbox"
                              aria-label={`Select voucher ${voucher.code}`}
                              checked={isSelected}
                              onChange={() => toggleSelectVoucher(voucher.id)}
                              className="rounded border-admin-border bg-admin-control accent-admin-accent"
                            />
                          </td>
                          <td className="px-4">
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  voucher.code,
                                  `Copied ${voucher.code}`
                                )
                              }
                              title="Click to copy code"
                              className="inline-flex items-center gap-1.5 font-mono text-[13px] font-medium text-admin-text hover:text-admin-accent transition-colors"
                            >
                              <span>{voucher.code}</span>
                              <Copy className="w-3 h-3 text-admin-text-muted" />
                            </button>
                          </td>
                          <td className="px-4 text-admin-text">
                            {voucher.plan ? (
                              <span>
                                {voucher.plan.name}{" "}
                                <span className="text-admin-text-muted tabular-nums">
                                  ({formatVoucherPrice(voucher.plan.price)})
                                </span>
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 text-admin-text-secondary">
                            {voucher.router?.name ?? "—"}
                          </td>
                          <td className="px-4">
                            <StatusBadge status={voucher.effectiveStatus} />
                          </td>
                          <td className="px-4 text-admin-text-secondary tabular-nums">
                            {formatDateTime(voucher.expiresAt)}
                          </td>
                          <td className="px-4 text-admin-text-muted tabular-nums">
                            {formatDateTime(voucher.createdAt)}
                          </td>
                          <td className="px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {voucher.effectiveStatus === "UNUSED" && (
                                <button
                                  type="button"
                                  onClick={() => setQrVoucher(voucher)}
                                  aria-label={`Show QR for ${voucher.code}`}
                                  title="Show QR code"
                                  className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Copy ${voucher.code} as message`}
                                title="Copy as message"
                                onClick={() =>
                                  void handleCopyRowMessage(voucher)
                                }
                                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>
                              {voucher.status === "REDEEMED" &&
                                voucher.sessionId && (
                                  <Link
                                    to={`/admin/sessions?sessionId=${encodeURIComponent(voucher.sessionId)}`}
                                    aria-label={`View session for ${voucher.code}`}
                                    title="View linked session"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-control text-xs font-medium text-admin-accent hover:bg-admin-control transition-colors"
                                  >
                                    <span>View session</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </Link>
                                )}
                              {voucher.status !== "REDEEMED" && (
                                <button
                                  type="button"
                                  aria-label={`Delete voucher ${voucher.code}`}
                                  title="Delete unused voucher"
                                  onClick={() =>
                                    setConfirmDelete({
                                      kind: "single",
                                      voucher,
                                    })
                                  }
                                  className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-danger hover:bg-admin-danger-bg transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {pagination.pages > 1 && (
              <div className="flex items-center justify-between text-xs text-admin-text-muted pt-1">
                <span className="font-mono tabular-nums">
                  Page {pagination.page} of {pagination.pages} ·{" "}
                  {pagination.total.toLocaleString()} total
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                    disabled={page <= 1}
                    className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPage((prev) => Math.min(pagination.pages, prev + 1))
                    }
                    disabled={page >= pagination.pages}
                    className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        <VoucherBatchesGrid
          batches={batches}
          printingBatchId={printingBatchId}
          formatDateTime={formatDateTime}
          onPrintBatchUnused={(batch) => void handlePrintBatchUnused(batch)}
          onRequestDeleteBatchUnused={(batch) =>
            setConfirmDelete({ kind: "batch", batch })
          }
          onViewBatchCodes={handleViewBatchCodes}
        />
      )}

      {confirmDelete && (
        <VoucherDeleteConfirmModal
          confirmation={confirmDelete}
          deleting={deleting}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}

      {wizardOpen && (
        <VoucherGenerateModal
          activePlans={activePlans}
          activeRouters={activeRouters}
          generating={generating}
          onClose={() => setWizardOpen(false)}
          onSubmit={handleGenerate}
        />
      )}

      {qrVoucher && (
        <VoucherQrModal
          voucher={qrVoucher}
          operatorName={resolvedOperatorName}
          operatorSlug={resolvedOperatorSlug}
          onClose={() => setQrVoucher(null)}
        />
      )}

      {printStudioState && (
        <VoucherPrintStudioModal
          vouchers={printStudioState.vouchers}
          title={printStudioState.title}
          operatorName={resolvedOperatorName}
          operatorSlug={resolvedOperatorSlug}
          onClose={() => setPrintStudioState(null)}
        />
      )}
    </div>
  );
};

export default VouchersManagement;
