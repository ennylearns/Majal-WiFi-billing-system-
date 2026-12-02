import type { CaptivePortalClock, CaptivePortalNavigation } from './types'

export type SearchParamsSetter = (
  nextInit: URLSearchParams | ((prev: URLSearchParams) => URLSearchParams)
) => void

const PRESERVED_QUERY_KEYS = ['mac', 'macAddress', 'ip', 'ipAddress', 'phone', 'email'] as const

export function createBrowserClock(): CaptivePortalClock {
  return {
    now: () => Date.now(),
    setTimeout(callback, ms) {
      const id = globalThis.setTimeout(callback, ms)
      return () => globalThis.clearTimeout(id)
    },
    setInterval(callback, ms) {
      const id = globalThis.setInterval(callback, ms)
      return () => globalThis.clearInterval(id)
    },
  }
}

export function createBrowserNavigation(
  setSearchParams: SearchParamsSetter
): CaptivePortalNavigation {
  return {
    setRouterId(routerId) {
      setSearchParams((prev) => {
        const next = new URLSearchParams()
        for (const key of PRESERVED_QUERY_KEYS) {
          const value = prev.get(key)
          if (value !== null) {
            next.set(key, value)
          }
        }
        next.set('routerId', routerId)
        return next
      })
    },
    redirectTo(url) {
      window.location.href = url
    },
  }
}
