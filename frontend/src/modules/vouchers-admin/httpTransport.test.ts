import { describe, expect, it } from 'vitest'
import { createHttpClient } from '../http'
import type { HttpTransport, HttpTransportRequest, HttpTransportResponse } from '../http'
import { createHttpVouchersAdminTransport } from './httpTransport'
import type {
  DeleteUnusedBatchVouchersResponse,
  DeleteVouchersResponse,
  GeneratedVoucherBatchResponse,
  OnboardingStatus,
  Plan,
  Router,
  VoucherBatch,
  VoucherListResponse,
} from '../../types'

function createStubTransport(
  responder: (
    request: HttpTransportRequest
  ) => Promise<HttpTransportResponse> | HttpTransportResponse
): {
  transport: HttpTransport
  requests: HttpTransportRequest[]
} {
  const requests: HttpTransportRequest[] = []
  const transport: HttpTransport = async (request) => {
    requests.push(request)
    return responder(request)
  }
  return { transport, requests }
}

const sampleVoucherList: VoucherListResponse = {
  vouchers: [],
  summary: {
    totalGenerated: 10,
    totalBatches: 1,
    unusedCount: 8,
    unusedValue: 4000,
    redeemedCount: 2,
    redeemedPercentage: 20,
    soldValue: 1000,
  },
  stockByPlan: [],
  pagination: { page: 2, limit: 50, total: 10, pages: 1 },
}

const sampleBatches: VoucherBatch[] = [
  {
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
  },
]

const sampleGeneratedBatch: GeneratedVoucherBatchResponse = {
  batch: {
    id: 'batch-2',
    operatorId: 'op-1',
    planId: 'plan-1',
    routerId: 'router-1',
    quantity: 5,
    expiresAt: null,
    createdAt: '2026-01-02T00:00:00.000Z',
    plan: {
      id: 'plan-1',
      name: '1 Hour',
      price: 500,
      duration: 60,
      dataLimit: 'Unlimited',
      speedLimit: '10Mbps',
    },
    router: {
      id: 'router-1',
      name: 'Main Router',
      location: 'Lobby',
    },
  },
  vouchers: [],
}

const sampleDeleteResponse: DeleteVouchersResponse = {
  deletedCount: 2,
  deletedBatchIds: ['batch-1'],
}

const sampleDeleteUnusedBatchResponse: DeleteUnusedBatchVouchersResponse = {
  deletedCount: 5,
  remainingCount: 2,
  batchDeleted: false,
}

const samplePlans: Plan[] = [
  {
    id: 'plan-1',
    name: '1 Hour',
    price: 500,
    duration: 60,
    dataLimit: 'Unlimited',
    speedLimit: '10Mbps',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const sampleRouters: Router[] = [
  {
    id: 'router-1',
    name: 'Main Router',
    location: 'Lobby',
    host: '10.0.0.1',
    port: 8728,
    username: 'admin',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const sampleOnboarding: OnboardingStatus = {
  gatewayConfigured: true,
  routerProvisioned: true,
  planCreated: true,
  completed: true,
  operatorSlug: 'majal-demo',
}

describe('createHttpVouchersAdminTransport', () => {
  it('sends authenticated voucher, batch, plan, router, and onboarding requests with expected routes, params, and payloads', async () => {
    const { transport: stub, requests } = createStubTransport(async (req) => {
      if (req.url === '/admin/vouchers' && req.method === 'GET') {
        return { status: 200, data: { success: true, data: sampleVoucherList } }
      }
      if (req.url === '/admin/vouchers/batches' && req.method === 'GET') {
        return { status: 200, data: { success: true, data: sampleBatches } }
      }
      if (req.url === '/admin/vouchers/batches' && req.method === 'POST') {
        return { status: 200, data: { success: true, data: sampleGeneratedBatch } }
      }
      if (req.url === '/admin/vouchers/v%2F1' && req.method === 'DELETE') {
        return { status: 200, data: { success: true, data: sampleDeleteResponse } }
      }
      if (req.url === '/admin/vouchers/bulk-delete' && req.method === 'POST') {
        return { status: 200, data: { success: true, data: sampleDeleteResponse } }
      }
      if (req.url === '/admin/vouchers/batches/b%2F1/unused' && req.method === 'DELETE') {
        return {
          status: 200,
          data: { success: true, data: sampleDeleteUnusedBatchResponse },
        }
      }
      if (req.url === '/admin/plans' && req.method === 'GET') {
        return { status: 200, data: { success: true, data: samplePlans } }
      }
      if (req.url === '/admin/routers' && req.method === 'GET') {
        return { status: 200, data: { success: true, data: sampleRouters } }
      }
      if (req.url === '/admin/onboarding' && req.method === 'GET') {
        return { status: 200, data: { success: true, data: sampleOnboarding } }
      }
      return { status: 404, data: { error: 'Not found' } }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpVouchersAdminTransport(client)

    await expect(
      transport.getVouchers({
        status: 'UNUSED',
        planId: 'plan-1',
        batchId: 'batch-1',
        search: 'ABCD',
        sort: 'code_asc',
        page: 2,
        limit: 50,
      })
    ).resolves.toEqual(sampleVoucherList)
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: '/admin/vouchers',
      params: {
        status: 'UNUSED',
        planId: 'plan-1',
        batchId: 'batch-1',
        search: 'ABCD',
        sort: 'code_asc',
        page: 2,
        limit: 50,
      },
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getVoucherBatches()).resolves.toEqual(sampleBatches)
    expect(requests[1]).toMatchObject({
      method: 'GET',
      url: '/admin/vouchers/batches',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(
      transport.generateVoucherBatch({
        planId: 'plan-1',
        routerId: 'router-1',
        quantity: 5,
        expiresAt: null,
      })
    ).resolves.toEqual(sampleGeneratedBatch)
    expect(requests[2]).toMatchObject({
      method: 'POST',
      url: '/admin/vouchers/batches',
      data: {
        planId: 'plan-1',
        routerId: 'router-1',
        quantity: 5,
        expiresAt: null,
      },
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.deleteVoucher('v/1')).resolves.toEqual(sampleDeleteResponse)
    expect(requests[3]).toMatchObject({
      method: 'DELETE',
      url: '/admin/vouchers/v%2F1',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.bulkDeleteVouchers(['v-1', 'v-2'])).resolves.toEqual(
      sampleDeleteResponse
    )
    expect(requests[4]).toMatchObject({
      method: 'POST',
      url: '/admin/vouchers/bulk-delete',
      data: { ids: ['v-1', 'v-2'] },
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.deleteUnusedBatchVouchers('b/1')).resolves.toEqual(
      sampleDeleteUnusedBatchResponse
    )
    expect(requests[5]).toMatchObject({
      method: 'DELETE',
      url: '/admin/vouchers/batches/b%2F1/unused',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getPlans()).resolves.toEqual(samplePlans)
    expect(requests[6]).toMatchObject({
      method: 'GET',
      url: '/admin/plans',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getRouters()).resolves.toEqual(sampleRouters)
    expect(requests[7]).toMatchObject({
      method: 'GET',
      url: '/admin/routers',
      headers: { Authorization: 'Bearer admin-jwt' },
    })

    await expect(transport.getOnboardingStatus?.()).resolves.toEqual(sampleOnboarding)
    expect(requests[8]).toMatchObject({
      method: 'GET',
      url: '/admin/onboarding',
      headers: { Authorization: 'Bearer admin-jwt' },
    })
  })

  it('normalizes HttpError with server error message or endpoint fallback message', async () => {
    const { transport: stub } = createStubTransport(async (req) => {
      if (req.url === '/admin/vouchers') {
        return { status: 500, data: {} }
      }
      if (req.url === '/admin/vouchers/batches' && req.method === 'GET') {
        return { status: 502, data: { error: 'Batches unavailable' } }
      }
      if (req.url === '/admin/vouchers/batches' && req.method === 'POST') {
        return { status: 400, data: {} }
      }
      if (req.url === '/admin/vouchers/v-1') {
        return { status: 404, data: {} }
      }
      if (req.url === '/admin/vouchers/bulk-delete') {
        return { status: 500, data: {} }
      }
      if (req.url === '/admin/vouchers/batches/b-1/unused') {
        return { status: 500, data: {} }
      }
      if (req.url === '/admin/plans') {
        return { status: 500, data: {} }
      }
      if (req.url === '/admin/routers') {
        return { status: 500, data: {} }
      }
      return { status: 500, data: {} }
    })

    const client = createHttpClient({ transport: stub, getToken: () => 'admin-jwt' })
    const transport = createHttpVouchersAdminTransport(client)

    await expect(transport.getVouchers()).rejects.toMatchObject({
      status: 500,
      message: 'Failed to load vouchers',
    })
    await expect(transport.getVoucherBatches()).rejects.toMatchObject({
      status: 502,
      message: 'Batches unavailable',
    })
    await expect(
      transport.generateVoucherBatch({ planId: 'p1', quantity: 10 })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Failed to generate voucher batch',
    })
    await expect(transport.deleteVoucher('v-1')).rejects.toMatchObject({
      status: 404,
      message: 'Failed to delete voucher',
    })
    await expect(transport.bulkDeleteVouchers(['v-1'])).rejects.toMatchObject({
      status: 500,
      message: 'Failed to delete selected vouchers',
    })
    await expect(transport.deleteUnusedBatchVouchers('b-1')).rejects.toMatchObject({
      status: 500,
      message: 'Failed to delete unused batch vouchers',
    })
    await expect(transport.getPlans()).rejects.toMatchObject({
      status: 500,
      message: 'Failed to load plans',
    })
    await expect(transport.getRouters()).rejects.toMatchObject({
      status: 500,
      message: 'Failed to load routers',
    })
    await expect(transport.getOnboardingStatus?.()).rejects.toMatchObject({
      status: 500,
      message: 'Failed to load onboarding status',
    })
  })
})
