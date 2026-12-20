import type {
  CaptivePortalClock,
  CaptivePortalNavigation,
  CaptivePortalStorage,
  PersistedVoucherSession,
} from './types'

export type SearchParamsSetter = (
  nextInit: URLSearchParams | ((prev: URLSearchParams) => URLSearchParams)
) => void

export const VOUCHER_SESSION_STORAGE_KEY = 'majal_portal_voucher_session'

const PRESERVED_QUERY_KEYS = [
  'mac',
  'macAddress',
  'ip',
  'ipAddress',
  'phone',
  'email',
  'voucher',
  'code',
] as const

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

function getSafeLocalStorage(): Storage | null {
  try {
    const candidate = globalThis.window?.localStorage
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate
    }
    return null
  } catch {
    return null
  }
}

export function createBrowserPortalStorage(): CaptivePortalStorage {
  return {
    readVoucherSession(): PersistedVoucherSession | null {
      const storage = getSafeLocalStorage()
      if (!storage) {
        return null
      }
      try {
        const raw = storage.getItem(VOUCHER_SESSION_STORAGE_KEY)
        if (!raw) {
          return null
        }
        const parsed = JSON.parse(raw) as Partial<PersistedVoucherSession>
        if (
          typeof parsed.voucherCode === 'string' &&
          typeof parsed.planName === 'string' &&
          typeof parsed.endTime === 'string' &&
          typeof parsed.routerId === 'string'
        ) {
          return {
            voucherCode: parsed.voucherCode,
            planName: parsed.planName,
            endTime: parsed.endTime,
            routerId: parsed.routerId,
          }
        }
        return null
      } catch {
        return null
      }
    },

    writeVoucherSession(record: PersistedVoucherSession): void {
      const storage = getSafeLocalStorage()
      if (!storage) {
        return
      }
      try {
        storage.setItem(VOUCHER_SESSION_STORAGE_KEY, JSON.stringify(record))
      } catch {
        return
      }
    },

    clearVoucherSession(): void {
      const storage = getSafeLocalStorage()
      if (!storage) {
        return
      }
      try {
        storage.removeItem(VOUCHER_SESSION_STORAGE_KEY)
      } catch {
        return
      }
    },
  }
}
