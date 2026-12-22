import type { HttpClient } from '../http'
import type {
  DeleteUnusedBatchVouchersResponse,
  DeleteVouchersResponse,
  GeneratedVoucherBatchResponse,
  GenerateVoucherBatchPayload,
  OnboardingStatus,
  Plan,
  Router,
  VoucherBatch,
  VoucherListResponse,
} from '../../types'
import type { VoucherListQueryParams, VouchersAdminTransport } from './types'

export function createHttpVouchersAdminTransport(
  client: HttpClient
): VouchersAdminTransport {
  return {
    getVouchers(params?: VoucherListQueryParams) {
      return client.requestObject<VoucherListResponse>({
        method: 'GET',
        url: '/admin/vouchers',
        params: params as Record<string, string | number | boolean | null | undefined>,
        authenticated: true,
        fallbackMessage: 'Failed to load vouchers',
      })
    },

    getVoucherBatches() {
      return client.requestList<VoucherBatch>({
        method: 'GET',
        url: '/admin/vouchers/batches',
        authenticated: true,
        fallbackMessage: 'Failed to load voucher batches',
      })
    },

    generateVoucherBatch(payload: GenerateVoucherBatchPayload) {
      return client.requestObject<GeneratedVoucherBatchResponse>({
        method: 'POST',
        url: '/admin/vouchers/batches',
        data: payload,
        authenticated: true,
        fallbackMessage: 'Failed to generate voucher batch',
      })
    },

    deleteVoucher(id: string) {
      return client.requestObject<DeleteVouchersResponse>({
        method: 'DELETE',
        url: `/admin/vouchers/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: 'Failed to delete voucher',
      })
    },

    bulkDeleteVouchers(ids: string[]) {
      return client.requestObject<DeleteVouchersResponse>({
        method: 'POST',
        url: '/admin/vouchers/bulk-delete',
        data: { ids },
        authenticated: true,
        fallbackMessage: 'Failed to delete selected vouchers',
      })
    },

    deleteUnusedBatchVouchers(batchId: string) {
      return client.requestObject<DeleteUnusedBatchVouchersResponse>({
        method: 'DELETE',
        url: `/admin/vouchers/batches/${encodeURIComponent(batchId)}/unused`,
        authenticated: true,
        fallbackMessage: 'Failed to delete unused batch vouchers',
      })
    },

    getPlans() {
      return client.requestList<Plan>({
        method: 'GET',
        url: '/admin/plans',
        authenticated: true,
        fallbackMessage: 'Failed to load plans',
      })
    },

    getRouters() {
      return client.requestList<Router>({
        method: 'GET',
        url: '/admin/routers',
        authenticated: true,
        fallbackMessage: 'Failed to load routers',
      })
    },

    getOnboardingStatus() {
      return client.requestObject<OnboardingStatus>({
        method: 'GET',
        url: '/admin/onboarding',
        authenticated: true,
        fallbackMessage: 'Failed to load onboarding status',
      })
    },
  }
}
