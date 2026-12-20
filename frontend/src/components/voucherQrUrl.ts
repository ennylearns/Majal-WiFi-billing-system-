export interface VoucherQrUrlParams {
  origin: string
  operatorSlug?: string
  routerId: string
  code: string
}

export function buildVoucherQrUrl({
  origin,
  operatorSlug,
  routerId,
  code,
}: VoucherQrUrlParams): string {
  const normalizedOrigin = origin.replace(/\/+$/, '')
  const trimmedSlug = operatorSlug?.trim()
  const params = new URLSearchParams({
    routerId,
    voucher: code,
  })

  if (trimmedSlug) {
    return `${normalizedOrigin}/p/${encodeURIComponent(trimmedSlug)}?${params.toString()}`
  }

  return `${normalizedOrigin}/?${params.toString()}`
}

export function formatVoucherPrice(amount: number): string {
  return `₦${amount.toLocaleString()}`
}
