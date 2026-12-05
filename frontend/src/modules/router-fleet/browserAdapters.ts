import type { RouterFleetClipboard, RouterFleetClock } from './types'

export function normalizePortalBaseUrl(raw?: string): string {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) {
    return ''
  }
  const withoutTrailingSlash = trimmed.replace(/\/+$/, '')
  if (/^https?:\/\//i.test(withoutTrailingSlash)) {
    return withoutTrailingSlash
  }
  return `https://${withoutTrailingSlash}`
}

export function resolvePortalBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' ? import.meta.env?.VITE_PORTAL_DOMAIN : undefined
  const normalizedConfigured = normalizePortalBaseUrl(configured)
  if (normalizedConfigured) {
    return normalizedConfigured
  }
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
  ) {
    return normalizePortalBaseUrl(window.location.origin)
  }
  return ''
}

export function buildCaptivePortalUrl(routerId: string, portalBaseUrl?: string): string {
  const resolvedBase = normalizePortalBaseUrl(portalBaseUrl ?? resolvePortalBaseUrl())
  const encodedId = encodeURIComponent(routerId)
  return resolvedBase ? `${resolvedBase}/?routerId=${encodedId}` : `/?routerId=${encodedId}`
}

export function createBrowserClipboard(): RouterFleetClipboard {
  return {
    async writeText(text) {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable')
      }
      await navigator.clipboard.writeText(text)
    },
  }
}

export function createBrowserClock(): RouterFleetClock {
  return {
    setTimeout(callback, ms) {
      const id = globalThis.setTimeout(callback, ms)
      return () => globalThis.clearTimeout(id)
    },
  }
}
