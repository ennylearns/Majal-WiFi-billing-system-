import { StrictMode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useVouchersAdmin } from './useVouchersAdmin'
import { createRuntime, RuntimeProvider } from '../runtime'
import type { HttpTransport } from '../modules/http'
import type { VouchersAdminTransport } from '../modules/vouchers-admin'

function createRuntimeWithTransport(transport?: HttpTransport) {
  return createRuntime({
    transport:
      transport ??
      (async (req) => {
        if (req.url === '/admin/vouchers') {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                vouchers: [
                  {
                    id: 'v-1',
                    operatorId: 'op-1',
                    batchId: 'b-1',
                    planId: 'p-1',
                    routerId: 'r-1',
                    code: 'AB23',
                    status: 'UNUSED',
                    effectiveStatus: 'UNUSED',
                    expiresAt: null,
                    redeemedAt: null,
                    sessionId: null,
                    createdAt: '2026-12-20T10:00:00.000Z',
                  },
                ],
                summary: {
                  totalGenerated: 1,
                  totalBatches: 1,
                  unusedCount: 1,
                  unusedValue: 500,
                  redeemedCount: 0,
                  redeemedPercentage: 0,
                  soldValue: 0,
                },
                stockByPlan: [],
                pagination: { page: 1, limit: 50, total: 1, pages: 1 },
              },
            },
          }
        }
        if (req.url === '/admin/vouchers/batches') {
          return { status: 200, data: { success: true, data: [] } }
        }
        if (req.url === '/admin/plans') {
          return { status: 200, data: { success: true, data: [] } }
        }
        if (req.url === '/admin/routers') {
          return { status: 200, data: { success: true, data: [] } }
        }
        if (req.url === '/admin/onboarding') {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                gatewayConfigured: true,
                routerProvisioned: true,
                planCreated: true,
                completed: true,
                operatorSlug: 'campus-wifi',
              },
            },
          }
        }
        return { status: 404, data: { success: false, error: 'Not found' } }
      }),
    storage: {
      read: () => ({
        token: 'test-token',
        userJson: null,
        lastVerifiedRaw: null,
      }),
      write: () => {},
      clear: () => {},
    },
    clock: { now: () => 1_700_000_000_000 },
  })
}

function HookProbe({
  transport,
  operatorSlug,
}: {
  transport?: VouchersAdminTransport
  operatorSlug?: string
}) {
  const { loading, vouchers, resolvedOperatorSlug } = useVouchersAdmin({
    transport,
    clipboard: { writeText: vi.fn() },
    notifier: vi.fn(),
    operatorSlug,
  })
  if (loading) {
    return <span>loading</span>
  }
  return (
    <div>
      <span data-testid="slug">{resolvedOperatorSlug ?? 'none'}</span>
      {vouchers.map((voucher) => (
        <span key={voucher.id}>{voucher.code}</span>
      ))}
    </div>
  )
}

describe('useVouchersAdmin', () => {
  it('loads initial vouchers over runtime httpClient and survives React StrictMode remount', async () => {
    const runtime = createRuntimeWithTransport()

    render(
      <StrictMode>
        <RuntimeProvider runtime={runtime}>
          <HookProbe />
        </RuntimeProvider>
      </StrictMode>
    )

    await waitFor(() => {
      expect(screen.getByText('AB23')).toBeInTheDocument()
      expect(screen.getByTestId('slug')).toHaveTextContent('campus-wifi')
    })
  })

  it('supports transport and operatorSlug overrides', async () => {
    const runtime = createRuntimeWithTransport()
    const customTransport: VouchersAdminTransport = {
      getVouchers: vi.fn().mockResolvedValue({
        vouchers: [
          {
            id: 'v-99',
            operatorId: 'op-1',
            batchId: 'b-1',
            planId: 'p-1',
            routerId: 'r-1',
            code: 'ZX99',
            status: 'UNUSED',
            effectiveStatus: 'UNUSED',
            expiresAt: null,
            redeemedAt: null,
            sessionId: null,
            createdAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        summary: {
          totalGenerated: 1,
          totalBatches: 1,
          unusedCount: 1,
          unusedValue: 500,
          redeemedCount: 0,
          redeemedPercentage: 0,
          soldValue: 0,
        },
        stockByPlan: [],
        pagination: { page: 1, limit: 50, total: 1, pages: 1 },
      }),
      getVoucherBatches: vi.fn().mockResolvedValue([]),
      generateVoucherBatch: vi.fn(),
      deleteVoucher: vi.fn(),
      bulkDeleteVouchers: vi.fn(),
      deleteUnusedBatchVouchers: vi.fn(),
      getPlans: vi.fn().mockResolvedValue([]),
      getRouters: vi.fn().mockResolvedValue([]),
      getOnboardingStatus: vi.fn().mockResolvedValue({
        gatewayConfigured: true,
        routerProvisioned: true,
        planCreated: true,
        completed: true,
        operatorSlug: 'ignored-slug',
      }),
    }

    render(
      <RuntimeProvider runtime={runtime}>
        <HookProbe transport={customTransport} operatorSlug="custom-slug" />
      </RuntimeProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('ZX99')).toBeInTheDocument()
      expect(screen.getByTestId('slug')).toHaveTextContent('custom-slug')
    })
  })
})
