import type {
  DeleteUnusedBatchVouchersResponse,
  DeleteVouchersResponse,
  GeneratedVoucherBatchResponse,
  GenerateVoucherBatchPayload,
  OnboardingStatus,
  Plan,
  Router,
  Voucher,
  VoucherBatch,
  VoucherListResponse,
  VoucherStockByPlanItem,
  VoucherSummaryKPIs,
} from '../../types'

export type VouchersAdminTab = 'all' | 'batches'
export type VoucherStatusFilter = 'ALL' | 'UNUSED' | 'USED' | 'EXPIRED'
export type VoucherSortOrder = 'newest' | 'oldest' | 'code_asc'

export type DeleteConfirmationState =
  | { kind: 'single'; voucher: Voucher }
  | { kind: 'bulk'; vouchers: Voucher[] }
  | { kind: 'batch'; batch: VoucherBatch }

export interface PrintStudioState {
  vouchers: Voucher[]
  title?: string
}

export interface VoucherListQueryParams {
  status?: string
  planId?: string
  batchId?: string
  search?: string
  sort?: string
  page?: number
  limit?: number
}

export interface VoucherPagination {
  page: number
  limit: number
  total: number
  pages: number
}

export interface VouchersAdminTransport {
  getVouchers(params?: VoucherListQueryParams): Promise<VoucherListResponse>
  getVoucherBatches(): Promise<VoucherBatch[]>
  generateVoucherBatch(
    payload: GenerateVoucherBatchPayload
  ): Promise<GeneratedVoucherBatchResponse>
  deleteVoucher(id: string): Promise<DeleteVouchersResponse>
  bulkDeleteVouchers(ids: string[]): Promise<DeleteVouchersResponse>
  deleteUnusedBatchVouchers(
    batchId: string
  ): Promise<DeleteUnusedBatchVouchersResponse>
  getPlans(): Promise<Plan[]>
  getRouters(): Promise<Router[]>
  getOnboardingStatus?: () => Promise<OnboardingStatus>
}

export interface VouchersAdminClipboard {
  writeText(text: string): Promise<void>
}

export type VouchersAdminNotice = {
  level: 'success' | 'error'
  message: string
}

export type VouchersAdminNotifier = (notice: VouchersAdminNotice) => void

export interface VouchersAdminSnapshot {
  activeTab: VouchersAdminTab
  vouchers: Voucher[]
  summary: VoucherSummaryKPIs
  stockByPlan: VoucherStockByPlanItem[]
  pagination: VoucherPagination
  page: number
  batches: VoucherBatch[]
  plans: Plan[]
  routers: Router[]
  activePlans: Plan[]
  activeRouters: Router[]
  statusFilter: VoucherStatusFilter
  planFilterId: string
  batchFilterId: string | null
  sortOrder: VoucherSortOrder
  searchInput: string
  hasActiveFilters: boolean
  loading: boolean
  refreshing: boolean
  errorMessage: string | null
  resolvedOperatorSlug: string | undefined
  wizardOpen: boolean
  generating: boolean
  lastGenerated: GeneratedVoucherBatchResponse | null
  selectedIds: string[]
  selectedVouchers: Voucher[]
  selectedUnusedVouchers: Voucher[]
  selectedPrintableVouchers: Voucher[]
  allVisibleSelected: boolean
  confirmDelete: DeleteConfirmationState | null
  deleting: boolean
  qrVoucher: Voucher | null
  printStudioState: PrintStudioState | null
  printingBatchId: string | null
}

export interface VouchersAdminModule {
  getSnapshot(): VouchersAdminSnapshot
  subscribe(listener: () => void): () => void
  dispose(): void
  loadInitial(): Promise<void>
  refresh(): Promise<void>
  setActiveTab(tab: VouchersAdminTab): void
  setStatusFilter(status: VoucherStatusFilter): Promise<void>
  setPlanFilter(planId: string): Promise<void>
  setSortOrder(sort: VoucherSortOrder): Promise<void>
  setSearchInput(search: string): Promise<void>
  toggleStockPlanFilter(planId: string): Promise<void>
  viewBatchCodes(batchId: string): Promise<void>
  clearBatchFilter(): Promise<void>
  clearAllFilters(): Promise<void>
  setPage(page: number): Promise<void>
  openWizard(): void
  closeWizard(): void
  dismissLastGenerated(): void
  generateBatch(payload: GenerateVoucherBatchPayload): Promise<void>
  toggleSelectVoucher(voucherId: string): void
  toggleSelectAll(): void
  clearSelection(): void
  copyVoucherCode(voucher: Voucher): Promise<void>
  copyRowShareMessage(voucher: Voucher): Promise<void>
  copyGeneratedShareMessage(): Promise<void>
  copySelectedCodes(): Promise<void>
  copySelectedShareMessage(): Promise<void>
  requestDeleteVoucher(voucher: Voucher): void
  requestBulkDelete(): void
  requestDeleteBatchUnused(batch: VoucherBatch): void
  cancelDelete(): void
  confirmDeleteAction(): Promise<void>
  openQrModal(voucher: Voucher): void
  closeQrModal(): void
  closePrintStudio(): void
  openPrintGenerated(): void
  openPrintSelected(): void
  openPrintBatchUnused(batch: VoucherBatch): Promise<void>
}
