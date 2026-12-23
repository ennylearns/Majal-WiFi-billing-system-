import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRuntime } from '../runtime'
import {
  createBrowserClipboard,
  createHttpVouchersAdminTransport,
  createToastNotifier,
  createVouchersAdminModule,
} from '../modules/vouchers-admin'
import type {
  VouchersAdminClipboard,
  VouchersAdminModule,
  VouchersAdminNotifier,
  VouchersAdminSnapshot,
  VouchersAdminTransport,
} from '../modules/vouchers-admin'

export interface UseVouchersAdminOptions {
  module?: VouchersAdminModule
  transport?: VouchersAdminTransport
  clipboard?: VouchersAdminClipboard
  notifier?: VouchersAdminNotifier
  operatorSlug?: string
}

export type UseVouchersAdminResult = VouchersAdminSnapshot &
  Omit<VouchersAdminModule, 'getSnapshot' | 'subscribe' | 'dispose'>

export function useVouchersAdmin(
  options?: UseVouchersAdminOptions
): UseVouchersAdminResult {
  const { httpClient } = useRuntime()

  const createDefaultModule = (): VouchersAdminModule =>
    createVouchersAdminModule({
      transport: options?.transport ?? createHttpVouchersAdminTransport(httpClient),
      clipboard: options?.clipboard ?? createBrowserClipboard(),
      notifier: options?.notifier ?? createToastNotifier(),
      operatorSlug: options?.operatorSlug,
    })

  const [internalModule, setInternalModule] = useState<VouchersAdminModule | null>(() =>
    options?.module ? null : createDefaultModule()
  )
  const module = options?.module ?? internalModule!
  const disposedOnUnmountRef = useRef(false)

  useEffect(() => {
    if (!options?.module && disposedOnUnmountRef.current) {
      disposedOnUnmountRef.current = false
      setInternalModule(createDefaultModule())
      return
    }
    void module.loadInitial()
    return () => {
      disposedOnUnmountRef.current = true
      module.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, options?.module])

  const snapshot = useSyncExternalStore(
    module.subscribe,
    module.getSnapshot,
    module.getSnapshot
  )

  return {
    ...snapshot,
    loadInitial: module.loadInitial,
    refresh: module.refresh,
    setActiveTab: module.setActiveTab,
    setStatusFilter: module.setStatusFilter,
    setPlanFilter: module.setPlanFilter,
    setSortOrder: module.setSortOrder,
    setSearchInput: module.setSearchInput,
    toggleStockPlanFilter: module.toggleStockPlanFilter,
    viewBatchCodes: module.viewBatchCodes,
    clearBatchFilter: module.clearBatchFilter,
    clearAllFilters: module.clearAllFilters,
    setPage: module.setPage,
    openWizard: module.openWizard,
    closeWizard: module.closeWizard,
    dismissLastGenerated: module.dismissLastGenerated,
    generateBatch: module.generateBatch,
    toggleSelectVoucher: module.toggleSelectVoucher,
    toggleSelectAll: module.toggleSelectAll,
    clearSelection: module.clearSelection,
    copyVoucherCode: module.copyVoucherCode,
    copyRowShareMessage: module.copyRowShareMessage,
    copyGeneratedShareMessage: module.copyGeneratedShareMessage,
    copySelectedCodes: module.copySelectedCodes,
    copySelectedShareMessage: module.copySelectedShareMessage,
    requestDeleteVoucher: module.requestDeleteVoucher,
    requestBulkDelete: module.requestBulkDelete,
    requestDeleteBatchUnused: module.requestDeleteBatchUnused,
    cancelDelete: module.cancelDelete,
    confirmDeleteAction: module.confirmDeleteAction,
    openQrModal: module.openQrModal,
    closeQrModal: module.closeQrModal,
    closePrintStudio: module.closePrintStudio,
    openPrintGenerated: module.openPrintGenerated,
    openPrintSelected: module.openPrintSelected,
    openPrintBatchUnused: module.openPrintBatchUnused,
  }
}
