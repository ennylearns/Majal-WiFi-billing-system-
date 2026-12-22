import type { Voucher } from '../../types'

export function buildShareMessage(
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

export function buildBulkShareMessage(vouchers: Voucher[]): string {
  if (vouchers.length === 0) {
    return ''
  }
  const firstPlan = vouchers[0].plan?.name ?? 'WiFi'
  const firstRouter = vouchers[0].router?.name ?? 'Hotspot'
  const allSame = vouchers.every(
    (v) =>
      (v.plan?.name ?? 'WiFi') === firstPlan &&
      (v.router?.name ?? 'Hotspot') === firstRouter
  )
  if (allSame) {
    return buildShareMessage(firstPlan, firstRouter, vouchers)
  }
  const lines = vouchers.map(
    (v) =>
      `${v.code} (${v.plan?.name ?? 'WiFi'}${v.router?.name ? ` · ${v.router.name}` : ''})`
  )
  return `WiFi Vouchers (${vouchers.length} codes):\n${lines.join('\n')}`
}
