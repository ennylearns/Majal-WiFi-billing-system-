import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Plus,
  RefreshCw,
  Copy,
  Printer,
  QrCode,
  Ticket,
  Layers,
  X,
  ArrowLeft,
  ArrowRight,
  Loader2,
  CheckCircle2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useRuntime } from '../runtime'
import { getErrorMessage } from '../modules/http'
import type {
  GeneratedVoucherBatchResponse,
  Plan,
  Router,
  Voucher,
  VoucherBatch,
  VoucherEffectiveStatus,
} from '../types'
import VoucherQrModal from './VoucherQrModal'
import VoucherPrintStudioModal from './VoucherPrintStudioModal'

const ELEVATED_CARD =
  'bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'

const QUANTITY_PRESETS = [10, 25, 50, 100]

type ActiveTab = 'all' | 'batches'

function formatCurrency(amount: number): string {
  return `₦${amount.toLocaleString()}`
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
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

function StatusBadge({ status }: { status: VoucherEffectiveStatus }) {
  if (status === 'UNUSED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-admin-accent/15 text-admin-text border border-admin-accent/30">
        Unused
      </span>
    )
  }
  if (status === 'REDEEMED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        Redeemed
      </span>
    )
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[11px] font-mono uppercase tracking-[0.05em] bg-admin-warning-bg text-admin-warning border border-admin-warning/30">
      Expired
    </span>
  )
}

interface VouchersManagementProps {
  onPrintBatch?: (result: GeneratedVoucherBatchResponse) => void
  operatorName?: string
  operatorSlug?: string
}

const VouchersManagement: React.FC<VouchersManagementProps> = ({
  onPrintBatch,
  operatorName,
  operatorSlug,
}) => {
  const { adminAuth, adminEndpoints } = useRuntime()

  const [activeTab, setActiveTab] = useState<ActiveTab>('all')
  const [vouchers, setVouchers] = useState<Voucher[]>([])
  const [batches, setBatches] = useState<VoucherBatch[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [routers, setRouters] = useState<Router[]>([])
  const [batchFilterId, setBatchFilterId] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardStep, setWizardStep] = useState<1 | 2>(1)
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [selectedRouterId, setSelectedRouterId] = useState('')
  const [quantityInput, setQuantityInput] = useState('10')
  const [expiresAtInput, setExpiresAtInput] = useState('')
  const [generating, setGenerating] = useState(false)

  const [lastGenerated, setLastGenerated] =
    useState<GeneratedVoucherBatchResponse | null>(null)
  const [fetchedOperatorSlug, setFetchedOperatorSlug] = useState<
    string | undefined
  >(undefined)
  const [selectedVoucherIds, setSelectedVoucherIds] = useState<string[]>([])
  const [qrVoucher, setQrVoucher] = useState<Voucher | null>(null)
  const [printStudioState, setPrintStudioState] = useState<{
    vouchers: Voucher[]
    title?: string
  } | null>(null)
  const [printingBatchId, setPrintingBatchId] = useState<string | null>(null)

  const resolvedOperatorName =
    operatorName?.trim() ||
    adminAuth.getSnapshot().user?.operatorName?.trim() ||
    'MAJAL WiFi'
  const resolvedOperatorSlug = operatorSlug?.trim() || fetchedOperatorSlug

  const selectedUnusedVouchers = useMemo(
    () =>
      vouchers.filter(
        (v) =>
          selectedVoucherIds.includes(v.id) && v.effectiveStatus === 'UNUSED'
      ),
    [vouchers, selectedVoucherIds]
  )

  const activePlans = useMemo(
    () => plans.filter((plan) => plan.isActive),
    [plans]
  )
  const activeRouters = useMemo(
    () => routers.filter((router) => router.isActive),
    [routers]
  )

  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.id === selectedPlanId) ?? null,
    [activePlans, selectedPlanId]
  )

  const inheritedRouter = useMemo(() => {
    if (!selectedPlan?.routerId) return null
    return (
      activeRouters.find((r) => r.id === selectedPlan.routerId) ??
      (selectedPlan.router
        ? {
            id: selectedPlan.router.id,
            name: selectedPlan.router.name,
            location: selectedPlan.router.location,
          }
        : null)
    )
  }, [selectedPlan, activeRouters])

  const loadData = useCallback(
    async (isRefresh = false, targetBatchId?: string | null) => {
      try {
        if (isRefresh) {
          setRefreshing(true)
        } else {
          setLoading(true)
        }
        setErrorMessage(null)
        const effectiveBatchId =
          targetBatchId !== undefined ? targetBatchId : batchFilterId
        const [vouchersRes, batchesRes, plansRes, routersRes, onboardingRes] =
          await Promise.all([
            adminEndpoints.getVouchers(
              effectiveBatchId ? { batchId: effectiveBatchId } : undefined
            ),
            adminEndpoints.getVoucherBatches(),
            adminEndpoints.getPlans(),
            adminEndpoints.getRouters(),
            adminEndpoints.getOnboardingStatus?.().catch(() => null) ??
              Promise.resolve(null),
          ])
        setVouchers(vouchersRes.vouchers)
        setBatches(batchesRes)
        setPlans(plansRes)
        setRouters(routersRes)
        if (onboardingRes?.operatorSlug) {
          setFetchedOperatorSlug(onboardingRes.operatorSlug)
        }
      } catch (error: unknown) {
        const message = getErrorMessage(error, 'Failed to load vouchers')
        setErrorMessage(message)
        toast.error(message)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [adminEndpoints, batchFilterId]
  )

  useEffect(() => {
    void loadData(false)
  }, [loadData])

  const openWizard = () => {
    const defaultPlan = activePlans[0]
    setSelectedPlanId(defaultPlan?.id ?? '')
    setSelectedRouterId(
      defaultPlan?.routerId ?? activeRouters[0]?.id ?? ''
    )
    setQuantityInput('10')
    setExpiresAtInput('')
    setWizardStep(1)
    setWizardOpen(true)
  }

  const handlePlanChange = (planId: string) => {
    setSelectedPlanId(planId)
    const plan = activePlans.find((p) => p.id === planId)
    if (plan?.routerId) {
      setSelectedRouterId(plan.routerId)
    } else {
      setSelectedRouterId((prev) => prev || activeRouters[0]?.id || '')
    }
  }

  const parsedQuantity = Number(quantityInput)
  const quantityValid =
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= 1000

  const effectiveWizardRouterId = selectedPlan?.routerId || selectedRouterId
  const canProceedToStep2 = Boolean(selectedPlanId && effectiveWizardRouterId)

  const handleGenerate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canProceedToStep2 || !quantityValid) return

    try {
      setGenerating(true)
      const expiresAtIso = expiresAtInput
        ? new Date(expiresAtInput).toISOString()
        : null
      const result = await adminEndpoints.generateVoucherBatch({
        planId: selectedPlanId,
        routerId: effectiveWizardRouterId,
        quantity: parsedQuantity,
        expiresAt: expiresAtIso,
      })
      setLastGenerated(result)
      setWizardOpen(false)
      toast.success(
        `Generated ${result.vouchers.length} voucher${result.vouchers.length === 1 ? '' : 's'}`
      )
      await loadData(true)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to generate voucher batch'))
    } finally {
      setGenerating(false)
    }
  }

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(successMessage)
    } catch {
      toast.error('Clipboard access unavailable')
    }
  }

  const handleCopyGeneratedMessage = async () => {
    if (!lastGenerated) return
    const message = buildShareMessage(
      lastGenerated.batch.plan.name,
      lastGenerated.batch.router.name,
      lastGenerated.vouchers
    )
    await copyText(message, 'Voucher message copied to clipboard')
  }

  const openPrintStudio = (targetVouchers: Voucher[], title?: string) => {
    setPrintStudioState({ vouchers: targetVouchers, title })
  }

  const handlePrintGenerated = () => {
    if (!lastGenerated) return
    if (onPrintBatch) {
      onPrintBatch(lastGenerated)
      return
    }
    openPrintStudio(lastGenerated.vouchers, lastGenerated.batch.plan.name)
  }

  const handlePrintBatchUnused = async (batch: VoucherBatch) => {
    try {
      setPrintingBatchId(batch.id)
      const response = await adminEndpoints.getVouchers({
        batchId: batch.id,
        status: 'UNUSED',
        limit: 1000,
      })
      const unused = response.vouchers.filter(
        (voucher) => voucher.effectiveStatus === 'UNUSED'
      )
      openPrintStudio(unused, batch.plan?.name)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Failed to load batch vouchers'))
    } finally {
      setPrintingBatchId(null)
    }
  }

  const toggleVoucherSelection = (voucherId: string) => {
    setSelectedVoucherIds((prev) =>
      prev.includes(voucherId)
        ? prev.filter((id) => id !== voucherId)
        : [...prev, voucherId]
    )
  }

  const handleViewBatchCodes = (batchId: string) => {
    setBatchFilterId(batchId)
    setActiveTab('all')
  }

  const clearBatchFilter = () => {
    setBatchFilterId(null)
  }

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
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={openWizard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            <span>Generate vouchers</span>
          </button>
        </div>
      </div>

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
                {lastGenerated.vouchers.length === 1 ? '' : 's'} for{' '}
                {lastGenerated.batch.plan.name}
              </p>
              <p className="text-xs text-admin-text-muted mt-0.5">
                Router: {lastGenerated.batch.router.name} ·{' '}
                {lastGenerated.vouchers
                  .slice(0, 6)
                  .map((v) => v.code)
                  .join(', ')}
                {lastGenerated.vouchers.length > 6
                  ? ` +${lastGenerated.vouchers.length - 6} more`
                  : ''}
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
            onClick={() => setActiveTab('all')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control text-[13px] font-medium transition-colors ${
              activeTab === 'all'
                ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                : 'text-admin-text-muted hover:text-admin-text'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>All codes</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('batches')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control text-[13px] font-medium transition-colors ${
              activeTab === 'batches'
                ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                : 'text-admin-text-muted hover:text-admin-text'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batches</span>
            <span className="ml-1 text-[11px] font-mono tabular-nums text-admin-text-muted">
              {batches.length}
            </span>
          </button>
        </div>

        {batchFilterId && activeTab === 'all' && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-admin-control border border-admin-border text-xs text-admin-text-secondary">
            <span className="font-mono">Batch: {batchFilterId.slice(0, 8)}</span>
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
      ) : activeTab === 'all' ? (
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
              onClick={openWizard}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>Generate vouchers</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {selectedUnusedVouchers.length > 0 && (
              <div className={`${ELEVATED_CARD} px-4 py-2.5 flex flex-wrap items-center justify-between gap-3`}>
                <span className="text-xs font-medium text-admin-text tabular-nums">
                  {selectedUnusedVouchers.length} unused voucher
                  {selectedUnusedVouchers.length === 1 ? '' : 's'} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openPrintStudio(
                        selectedUnusedVouchers,
                        'Selected vouchers'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedVoucherIds([])}
                    className="px-2.5 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            <div className={`${ELEVATED_CARD} overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-admin-canvas border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary h-10">
                      <th className="pl-4 pr-2 w-10 font-medium">
                        <span className="sr-only">Select</span>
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
                    {vouchers.map((voucher) => (
                      <tr
                        key={voucher.id}
                        className="h-12 hover:bg-admin-control/50 transition-colors"
                      >
                        <td className="pl-4 pr-2">
                          {voucher.effectiveStatus === 'UNUSED' && (
                            <input
                              type="checkbox"
                              aria-label={`Select voucher ${voucher.code}`}
                              checked={selectedVoucherIds.includes(voucher.id)}
                              onChange={() =>
                                toggleVoucherSelection(voucher.id)
                              }
                              className="rounded border-admin-border bg-admin-control text-admin-accent focus:ring-admin-accent"
                            />
                          )}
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
                              {voucher.plan.name}{' '}
                              <span className="text-admin-text-muted tabular-nums">
                                ({formatCurrency(voucher.plan.price)})
                              </span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 text-admin-text-secondary">
                          {voucher.router?.name ?? '—'}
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
                          {voucher.effectiveStatus === 'UNUSED' && (
                            <button
                              type="button"
                              onClick={() => setQrVoucher(voucher)}
                              aria-label={`Show QR for ${voucher.code}`}
                              title="Show QR code"
                              className="inline-flex items-center justify-center p-1.5 rounded-control text-admin-text-secondary hover:text-admin-text hover:bg-admin-control border border-transparent hover:border-admin-border transition-colors"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      ) : batches.length === 0 ? (
        <div
          className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center text-center gap-3`}
        >
          <Layers className="w-8 h-8 text-admin-text-muted" />
          <div>
            <p className="text-[14px] font-medium text-admin-text">
              No voucher batches yet
            </p>
            <p className="text-[13px] text-admin-text-muted mt-1">
              Batches appear here whenever you generate prepaid codes.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {batches.map((batch) => (
            <div
              key={batch.id}
              className={`${ELEVATED_CARD} p-5 flex flex-col justify-between gap-4`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-semibold text-admin-text">
                    {batch.plan?.name ?? 'Unknown Plan'}
                  </h2>
                  <p className="text-xs text-admin-text-muted mt-0.5">
                    {batch.router?.name ?? 'Unknown Router'} ·{' '}
                    {formatDateTime(batch.createdAt)}
                  </p>
                </div>
                {batch.plan && (
                  <span className="text-xs font-mono tabular-nums text-admin-text-secondary">
                    {formatCurrency(batch.plan.price)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                <span className="text-admin-text font-medium">
                  {batch.totalCount} codes
                </span>
                <span className="text-admin-text-secondary">
                  {batch.unusedCount} ready
                </span>
                <span className="text-emerald-300">
                  {batch.redeemedCount} redeemed
                </span>
                {batch.expiredCount > 0 && (
                  <span className="text-admin-warning">
                    {batch.expiredCount} expired
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-admin-border">
                <span className="text-xs text-admin-text-muted">
                  Expires: {formatDateTime(batch.expiresAt)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      batch.unusedCount === 0 || printingBatchId === batch.id
                    }
                    onClick={() => void handlePrintBatchUnused(batch)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors disabled:opacity-50"
                  >
                    {printingBatchId === batch.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Printer className="w-3.5 h-3.5" />
                    )}
                    <span>Print unused</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleViewBatchCodes(batch.id)}
                    className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                  >
                    View codes
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="generate-vouchers-title"
            className={`${ELEVATED_CARD} w-full max-w-lg overflow-hidden`}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-admin-border">
              <div>
                <h2
                  id="generate-vouchers-title"
                  className="font-display text-base font-semibold text-admin-text"
                >
                  Generate vouchers
                </h2>
                <p className="text-xs font-mono uppercase tracking-[0.05em] text-admin-text-muted mt-0.5">
                  Step {wizardStep} of 2 ·{' '}
                  {wizardStep === 1 ? 'Plan & Router' : 'Quantity & Expiry'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGenerate} className="p-5 space-y-5">
              {wizardStep === 1 ? (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="voucher-plan-select"
                      className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                    >
                      Plan
                    </label>
                    <select
                      id="voucher-plan-select"
                      value={selectedPlanId}
                      onChange={(e) => handlePlanChange(e.target.value)}
                      required
                      className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                    >
                      <option value="">Select an active plan</option>
                      {activePlans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} — {formatCurrency(plan.price)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedPlan?.routerId ? (
                    <div className="p-3 rounded-control bg-admin-canvas border border-admin-border text-xs text-admin-text-secondary">
                      <span className="font-mono uppercase tracking-[0.05em] text-admin-text-muted block mb-1">
                        Router (Inherited from plan)
                      </span>
                      <span className="text-[13px] text-admin-text font-medium">
                        {inheritedRouter
                          ? `${inheritedRouter.name} — ${inheritedRouter.location}`
                          : selectedPlan.routerId}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="voucher-router-select"
                        className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                      >
                        Router
                      </label>
                      <select
                        id="voucher-router-select"
                        value={selectedRouterId}
                        onChange={(e) => setSelectedRouterId(e.target.value)}
                        required
                        className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                      >
                        <option value="">Select a router</option>
                        {activeRouters.map((router) => (
                          <option key={router.id} value={router.id}>
                            {router.name} — {router.location}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-admin-border">
                    <button
                      type="button"
                      onClick={() => setWizardOpen(false)}
                      className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!canProceedToStep2}
                      onClick={() => setWizardStep(2)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
                    >
                      <span>Next</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-2">
                    <label
                      htmlFor="voucher-quantity-input"
                      className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                    >
                      Quantity
                    </label>
                    <input
                      id="voucher-quantity-input"
                      type="number"
                      min={1}
                      max={1000}
                      value={quantityInput}
                      onChange={(e) => setQuantityInput(e.target.value)}
                      required
                      className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text tabular-nums focus:outline-none focus:border-admin-border-strong"
                    />
                    <div className="flex items-center gap-1.5">
                      {QUANTITY_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setQuantityInput(String(preset))}
                          className="px-2.5 py-1 rounded-badge bg-admin-canvas border border-admin-border text-xs font-mono tabular-nums text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-admin-text-muted">
                      Between 1 and 1,000 unique 4-character codes per batch.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="voucher-expiry-input"
                      className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                    >
                      Expiry date (Optional)
                    </label>
                    <input
                      id="voucher-expiry-input"
                      type="datetime-local"
                      value={expiresAtInput}
                      onChange={(e) => setExpiresAtInput(e.target.value)}
                      className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                    />
                    <p className="text-xs text-admin-text-muted">
                      Unused codes past this date cannot be redeemed.
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-admin-border">
                    <button
                      type="button"
                      onClick={() => setWizardStep(1)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>

                    <button
                      type="submit"
                      disabled={generating || !quantityValid}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
                    >
                      {generating && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>
                        Generate {quantityValid ? parsedQuantity : ''}{' '}
                        {parsedQuantity === 1 ? 'voucher' : 'vouchers'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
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
  )
}

export default VouchersManagement
