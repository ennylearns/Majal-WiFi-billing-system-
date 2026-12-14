import type { RouterFleetClipboard, RouterFleetClock } from './types'

export interface PortalBaseUrlOptions {
  portalDomain?: string
  location?: { origin?: string } | null
}

export interface BrowserClipboardOptions {
  clipboard?: RouterFleetClipboard | null
}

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

export function resolvePortalBaseUrl(options?: PortalBaseUrlOptions): string {
  const configured =
    options && 'portalDomain' in options
      ? options.portalDomain
      : typeof import.meta !== 'undefined'
        ? import.meta.env?.VITE_PORTAL_DOMAIN
        : undefined
  const normalizedConfigured = normalizePortalBaseUrl(configured)
  if (normalizedConfigured) {
    return normalizedConfigured
  }
  const location =
    options && 'location' in options
      ? options.location
      : typeof window !== 'undefined'
        ? window.location
        : undefined
  if (location?.origin && location.origin !== 'null') {
    return normalizePortalBaseUrl(location.origin)
  }
  return ''
}

export function buildCaptivePortalUrl(
  routerId: string,
  portalBaseUrl?: string,
  options?: PortalBaseUrlOptions
): string {
  const resolvedBase = normalizePortalBaseUrl(portalBaseUrl ?? resolvePortalBaseUrl(options))
  const encodedId = encodeURIComponent(routerId)
  return resolvedBase ? `${resolvedBase}/?routerId=${encodedId}` : `/?routerId=${encodedId}`
}

export function createBrowserClipboard(options?: BrowserClipboardOptions): RouterFleetClipboard {
  return {
    async writeText(text) {
      const target =
        options && 'clipboard' in options
          ? options.clipboard
          : typeof navigator !== 'undefined'
            ? navigator.clipboard
            : undefined
      if (!target?.writeText) {
        throw new Error('Clipboard unavailable')
      }
      await target.writeText(text)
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
