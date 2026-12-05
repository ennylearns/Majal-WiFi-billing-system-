import React, { useRef } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { Check, Copy, Download, ExternalLink, Printer, QrCode } from 'lucide-react'

interface PortalQrCardProps {
  routerName: string
  routerLocation?: string
  portalUrl: string
  copied?: boolean
  onCopy?: (url: string) => void
}

function buildQrDownloadFilename(routerName: string): string {
  const slug = routerName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `majal-portal-${slug || 'router'}.png`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const PortalQrCard: React.FC<PortalQrCardProps> = ({
  routerName,
  routerLocation,
  portalUrl,
  copied = false,
  onCopy,
}) => {
  const qrContainerRef = useRef<HTMLDivElement>(null)

  const handleDownloadPng = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas')
    if (!canvas || typeof canvas.toDataURL !== 'function') {
      return
    }
    const dataUrl = canvas.toDataURL('image/png')
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = buildQrDownloadFilename(routerName)
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const handlePrint = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas')
    let qrDataUrl = ''
    if (canvas && typeof canvas.toDataURL === 'function') {
      try {
        qrDataUrl = canvas.toDataURL('image/png')
      } catch {
        qrDataUrl = ''
      }
    }

    const printWindow =
      typeof window !== 'undefined' && typeof window.open === 'function'
        ? window.open('', '_blank', 'width=480,height=640')
        : null

    if (printWindow && printWindow.document) {
      const safeName = escapeHtml(routerName)
      const safeLocation = routerLocation ? escapeHtml(routerLocation) : ''
      const safeUrl = escapeHtml(portalUrl)
      const qrMarkup = qrDataUrl
        ? `<img src="${escapeHtml(qrDataUrl)}" alt="Captive Portal QR" style="width:220px;height:220px;display:block;margin:0 auto 16px;" />`
        : ''
      printWindow.document.write(
        `<!doctype html><html><head><title>${safeName} — Captive Portal QR</title><style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:32px;display:flex;justify-content:center;background:#fff;color:#0f172a}.card{border:1px solid #cbd5e1;border-radius:12px;padding:28px;max-width:360px;width:100%;text-align:center}.eyebrow{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:8px}h1{font-size:20px;margin:0 0 4px}.loc{font-size:13px;color:#475569;margin:0 0 20px}.url{font-family:monospace;font-size:11px;word-break:break-all;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;color:#0f172a}</style></head><body><div class="card"><div class="eyebrow">WiFi Captive Portal</div><h1>${safeName}</h1>${safeLocation ? `<p class="loc">${safeLocation}</p>` : ''}${qrMarkup}<div class="url">${safeUrl}</div></div></body></html>`
      )
      printWindow.document.close()
      printWindow.focus?.()
      printWindow.print?.()
      return
    }

    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print()
    }
  }

  return (
    <div className="p-4 rounded-control bg-admin-canvas border border-admin-border space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <QrCode className="w-4 h-4 text-admin-accent shrink-0" />
          <div className="min-w-0">
            <span className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary block">
              Captive Portal Link &amp; QR
            </span>
            <span className="text-[11px] text-admin-text-muted block truncate">
              Share or print signage so users land directly on this router&apos;s Captive Portal.
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
        <div
          ref={qrContainerRef}
          className="p-2.5 rounded-control bg-white border border-admin-border shrink-0"
        >
          <QRCodeCanvas
            value={portalUrl}
            size={140}
            level="M"
            includeMargin={true}
            bgColor="#ffffff"
            fgColor="#0f172a"
          />
        </div>

        <div className="flex-1 min-w-0 w-full space-y-3">
          <div className="px-3 py-2 rounded-control bg-black/40 border border-admin-border">
            <code className="text-xs font-mono text-admin-text break-all select-all">
              {portalUrl}
            </code>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCopy?.(portalUrl)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy link'}
            </button>

            <a
              href={portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open portal
            </a>

            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PortalQrCard
