import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Printer, X, LayoutGrid, AlignJustify, List } from 'lucide-react'
import type { Voucher } from '../types'
import { buildVoucherQrUrl, formatVoucherPrice } from './voucherQrUrl'

export type PrintStudioLayout = 'cards' | 'strips' | 'sheet'
export type PrintStudioColumns = 2 | 3 | 4

export interface VoucherPrintStudioModalProps {
  vouchers: Voucher[]
  title?: string
  operatorName: string
  operatorSlug?: string
  origin?: string
  onClose: () => void
}

const COLUMN_OPTIONS: PrintStudioColumns[] = [2, 3, 4]

const GRID_CLASS_BY_COLUMNS: Record<PrintStudioColumns, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
}

const VoucherPrintStudioModal: React.FC<VoucherPrintStudioModalProps> = ({
  vouchers,
  title,
  operatorName,
  operatorSlug,
  origin,
  onClose,
}) => {
  const [layout, setLayout] = useState<PrintStudioLayout>('cards')
  const [columns, setColumns] = useState<PrintStudioColumns>(3)
  const [showQr, setShowQr] = useState(true)
  const [showPrice, setShowPrice] = useState(true)

  useEffect(() => {
    document.body.classList.add('voucher-print-active')
    return () => {
      document.body.classList.remove('voucher-print-active')
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const resolvedOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  const effectiveColumns = layout === 'strips' ? 1 : columns
  const supportsColumns = layout === 'cards' || layout === 'sheet'
  const supportsQr = layout === 'cards' || layout === 'strips'

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print()
    }
  }

  const content = (
    <div
      className="voucher-print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-studio-title"
        className="voucher-print-dialog w-full max-w-5xl max-h-[92vh] flex flex-col bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden"
      >
        <div className="voucher-print-chrome flex items-center justify-between px-5 py-4 border-b border-admin-border shrink-0">
          <div>
            <h2
              id="print-studio-title"
              className="font-display text-base font-semibold text-admin-text"
            >
              Print Studio
            </h2>
            <p className="text-xs text-admin-text-muted mt-0.5 tabular-nums">
              {title ? `${title} · ` : ''}
              {vouchers.length} voucher{vouchers.length === 1 ? '' : 's'} ready
              to print
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={vouchers.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Print Studio"
              className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="voucher-print-chrome px-5 py-3 border-b border-admin-border bg-admin-canvas/70 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-control bg-admin-control border border-admin-border">
              <button
                type="button"
                aria-pressed={layout === 'cards'}
                onClick={() => setLayout('cards')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-badge text-xs font-medium transition-colors ${
                  layout === 'cards'
                    ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                    : 'text-admin-text-muted hover:text-admin-text border border-transparent'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>

              <button
                type="button"
                aria-pressed={layout === 'strips'}
                onClick={() => setLayout('strips')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-badge text-xs font-medium transition-colors ${
                  layout === 'strips'
                    ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                    : 'text-admin-text-muted hover:text-admin-text border border-transparent'
                }`}
              >
                <AlignJustify className="w-3.5 h-3.5" />
                <span>Strips</span>
              </button>

              <button
                type="button"
                aria-pressed={layout === 'sheet'}
                onClick={() => setLayout('sheet')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-badge text-xs font-medium transition-colors ${
                  layout === 'sheet'
                    ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                    : 'text-admin-text-muted hover:text-admin-text border border-transparent'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Code sheet</span>
              </button>
            </div>

            {supportsColumns && (
              <div className="inline-flex items-center gap-1 p-1 rounded-control bg-admin-control border border-admin-border">
                {COLUMN_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={columns === option}
                    onClick={() => setColumns(option)}
                    className={`px-2.5 py-1 rounded-badge text-xs font-mono tabular-nums transition-colors ${
                      columns === option
                        ? 'bg-admin-surface text-admin-text border border-admin-border-strong'
                        : 'text-admin-text-muted hover:text-admin-text border border-transparent'
                    }`}
                  >
                    {option} cols
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-admin-text-secondary">
            {supportsQr && (
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showQr}
                  onChange={(event) => setShowQr(event.target.checked)}
                  className="rounded border-admin-border bg-admin-control text-admin-accent focus:ring-admin-accent"
                />
                <span>Show QR codes</span>
              </label>
            )}

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(event) => setShowPrice(event.target.checked)}
                className="rounded border-admin-border bg-admin-control text-admin-accent focus:ring-admin-accent"
              />
              <span>Show price</span>
            </label>
          </div>
        </div>

        <div className="voucher-print-scroll flex-1 overflow-y-auto bg-admin-canvas p-6">
          {vouchers.length === 0 ? (
            <div className="bg-admin-surface border border-admin-border rounded-[10px] p-12 text-center">
              <p className="text-sm font-medium text-admin-text">
                No unused vouchers available to print
              </p>
              <p className="text-xs text-admin-text-muted mt-1">
                Generate a new batch or select unused vouchers first.
              </p>
            </div>
          ) : (
            <div
              data-testid="print-studio-sheet"
              data-layout={layout}
              data-columns={String(effectiveColumns)}
              className="voucher-print-sheet mx-auto max-w-[210mm] bg-white text-slate-900 rounded-lg border border-slate-200 p-6 shadow-sm"
            >
              {layout === 'sheet' && (
                <div className="flex items-baseline justify-between border-b border-slate-200 pb-3 mb-4">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-[0.08em] text-slate-500">
                      {operatorName}
                    </p>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {title || 'WiFi Voucher Code Sheet'}
                    </h3>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {vouchers.length} code{vouchers.length === 1 ? '' : 's'}
                  </span>
                </div>
              )}

              {layout === 'cards' && (
                <div
                  className={`grid ${GRID_CLASS_BY_COLUMNS[columns]} gap-3`}
                >
                  {vouchers.map((voucher) => {
                    const qrUrl = buildVoucherQrUrl({
                      origin: resolvedOrigin,
                      operatorSlug,
                      routerId: voucher.routerId,
                      code: voucher.code,
                    })

                    return (
                      <article
                        key={voucher.id}
                        className="voucher-print-item border border-slate-300 rounded-lg p-3 flex flex-col justify-between gap-2.5 bg-white"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-mono uppercase tracking-[0.06em] text-slate-500 truncate">
                              {operatorName}
                            </p>
                            {voucher.plan && (
                              <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                                {voucher.plan.name}
                              </p>
                            )}
                          </div>
                          {showPrice && voucher.plan && (
                            <span className="text-xs font-mono font-semibold tabular-nums text-slate-900 shrink-0">
                              {formatVoucherPrice(voucher.plan.price)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-mono uppercase tracking-[0.06em] text-slate-400">
                              Voucher Code
                            </p>
                            <p className="font-mono text-xl font-bold tracking-[0.18em] text-slate-950">
                              {voucher.code}
                            </p>
                            {voucher.router && (
                              <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                {voucher.router.name}
                              </p>
                            )}
                          </div>

                          {showQr && (
                            <div
                              data-testid="print-voucher-qr"
                              className="p-1 bg-white border border-slate-200 rounded shrink-0"
                            >
                              <QRCodeSVG
                                value={qrUrl}
                                size={columns === 4 ? 56 : 68}
                                level="M"
                                includeMargin={false}
                                bgColor="#ffffff"
                                fgColor="#0f172a"
                              />
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}

              {layout === 'strips' && (
                <div className="grid grid-cols-1 gap-3">
                  {vouchers.map((voucher) => {
                    const qrUrl = buildVoucherQrUrl({
                      origin: resolvedOrigin,
                      operatorSlug,
                      routerId: voucher.routerId,
                      code: voucher.code,
                    })

                    return (
                      <article
                        key={voucher.id}
                        className="voucher-print-item border border-dashed border-slate-400 rounded-md px-4 py-3 flex items-center justify-between gap-4 bg-white"
                      >
                        <div className="flex items-center gap-5 min-w-0">
                          <div className="pr-5 border-r border-dashed border-slate-300 shrink-0">
                            <p className="text-[10px] font-mono uppercase tracking-[0.08em] text-slate-500">
                              WiFi Code
                            </p>
                            <p className="font-mono text-2xl font-bold tracking-[0.2em] text-slate-950">
                              {voucher.code}
                            </p>
                          </div>

                          <div className="min-w-0">
                            <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-slate-500 truncate">
                              {operatorName}
                            </p>
                            <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                              {voucher.plan?.name ?? 'WiFi Access'}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-slate-600 mt-0.5">
                              {showPrice && voucher.plan && (
                                <span className="font-mono font-semibold tabular-nums text-slate-900">
                                  {formatVoucherPrice(voucher.plan.price)}
                                </span>
                              )}
                              {voucher.router && (
                                <span className="truncate">
                                  {voucher.router.name}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {showQr && (
                          <div
                            data-testid="print-voucher-qr"
                            className="p-1 bg-white border border-slate-200 rounded shrink-0"
                          >
                            <QRCodeSVG
                              value={qrUrl}
                              size={64}
                              level="M"
                              includeMargin={false}
                              bgColor="#ffffff"
                              fgColor="#0f172a"
                            />
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}

              {layout === 'sheet' && (
                <div
                  className={`grid ${GRID_CLASS_BY_COLUMNS[columns]} gap-2`}
                >
                  {vouchers.map((voucher) => (
                    <div
                      key={voucher.id}
                      className="voucher-print-item border border-slate-200 rounded px-3 py-2 flex items-center justify-between gap-2 bg-white"
                    >
                      <span className="font-mono text-base font-bold tracking-[0.16em] text-slate-950">
                        {voucher.code}
                      </span>
                      <div className="text-right min-w-0">
                        {voucher.plan && (
                          <p className="text-[11px] font-medium text-slate-700 truncate">
                            {voucher.plan.name}
                          </p>
                        )}
                        {showPrice && voucher.plan && (
                          <p className="text-[11px] font-mono tabular-nums text-slate-500">
                            {formatVoucherPrice(voucher.plan.price)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )

  if (typeof document === 'undefined') {
    return content
  }

  return createPortal(content, document.body)
}

export default VoucherPrintStudioModal
