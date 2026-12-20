import React, { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Check, Copy, X } from 'lucide-react'
import toast from 'react-hot-toast'
import type { Voucher } from '../types'
import { buildVoucherQrUrl, formatVoucherPrice } from './voucherQrUrl'

export interface VoucherQrModalProps {
  voucher: Voucher | null
  operatorName: string
  operatorSlug?: string
  origin?: string
  onClose: () => void
}

const VoucherQrModal: React.FC<VoucherQrModalProps> = ({
  voucher,
  operatorName,
  operatorSlug,
  origin,
  onClose,
}) => {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setCopied(false)
  }, [voucher?.id])

  useEffect(() => {
    if (!voucher) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [voucher, onClose])

  if (!voucher) {
    return null
  }

  const resolvedOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  const qrUrl = buildVoucherQrUrl({
    origin: resolvedOrigin,
    operatorSlug,
    routerId: voucher.routerId,
    code: voucher.code,
  })

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl)
      setCopied(true)
      toast.success('Voucher link copied to clipboard')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Clipboard access unavailable')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voucher-qr-modal-title"
        className="w-full max-w-md bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-admin-border">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted">
              {operatorName}
            </p>
            <h2
              id="voucher-qr-modal-title"
              className="font-display text-base font-semibold text-admin-text mt-0.5"
            >
              Voucher QR Code
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="w-full px-4 py-3 rounded-control bg-admin-canvas border border-admin-border">
              <p className="text-[11px] font-mono uppercase tracking-[0.08em] text-admin-text-muted">
                Access Code
              </p>
              <p className="font-mono text-3xl font-semibold tracking-[0.22em] text-admin-text mt-1">
                {voucher.code}
              </p>
              {voucher.plan && (
                <p className="text-[13px] text-admin-text-secondary mt-1.5">
                  <span>{voucher.plan.name}</span>
                  <span className="mx-1.5 text-admin-text-muted">·</span>
                  <span className="font-mono tabular-nums text-admin-text">
                    {formatVoucherPrice(voucher.plan.price)}
                  </span>
                </p>
              )}
              {voucher.router && (
                <p className="text-xs text-admin-text-muted mt-0.5">
                  {voucher.router.name}
                </p>
              )}
            </div>

            <div
              data-testid="voucher-qr-svg"
              className="p-4 rounded-[10px] bg-white border border-admin-border"
            >
              <QRCodeSVG
                value={qrUrl}
                size={192}
                level="M"
                includeMargin={false}
                bgColor="#ffffff"
                fgColor="#0f172a"
              />
            </div>

            <div className="w-full px-3 py-2 rounded-control bg-admin-control border border-admin-border text-center">
              <code className="text-xs font-mono text-admin-text-secondary break-all select-all">
                {qrUrl}
              </code>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-admin-border">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
            >
              Close
            </button>

            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 transition-opacity"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Copied!' : 'Copy link'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default VoucherQrModal
