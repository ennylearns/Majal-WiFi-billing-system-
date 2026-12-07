import type { SubscriptionStatus } from '../types'

export function getSubscriptionStatusBadgeClass(status: SubscriptionStatus): string {
  if (status === 'ACTIVE' || status === 'EXEMPT') {
    return 'bg-admin-accent-bg text-admin-text border-admin-accent/35'
  }
  if (status === 'TRIAL' || status === 'GRACE') {
    return 'bg-admin-warning-bg text-admin-warning border-admin-warning/30'
  }
  return 'bg-admin-danger-bg text-admin-danger border-admin-danger/30'
}

export function formatSubscriptionDate(
  value: string | null | undefined,
  locale?: string
): string {
  if (!value) {
    return '—'
  }
  try {
    return new Date(value).toLocaleDateString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return value
  }
}

export function formatOperatorExpiryDate(operator: {
  billingExempt: boolean
  subscriptionStatus: SubscriptionStatus
  expiryDate?: string | null
  subscriptionExpiresAt?: string | null
  trialEndsAt?: string | null
}): string {
  if (operator.billingExempt && operator.subscriptionStatus === 'EXEMPT') {
    return 'Exempt'
  }
  return formatSubscriptionDate(
    operator.expiryDate ?? operator.subscriptionExpiresAt ?? operator.trialEndsAt,
    'en-NG'
  )
}
