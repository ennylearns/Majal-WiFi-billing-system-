import type { AdminAuthClock, AdminAuthStorage, StorageLike } from './types'

export const ADMIN_AUTH_STORAGE_KEYS = ['auth_token', 'user', 'last_token_verified'] as const

const TOKEN_KEY = ADMIN_AUTH_STORAGE_KEYS[0]
const USER_KEY = ADMIN_AUTH_STORAGE_KEYS[1]
const LAST_VERIFIED_KEY = ADMIN_AUTH_STORAGE_KEYS[2]

function resolveDefaultStorage(): StorageLike | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

export function createBrowserAdminAuthStorage(
  storage: StorageLike | undefined = resolveDefaultStorage()
): AdminAuthStorage {
  function clearKeys(): void {
    for (const key of ADMIN_AUTH_STORAGE_KEYS) {
      try {
        storage?.removeItem(key)
      } catch {
      }
    }
  }

  return {
    read() {
      try {
        return {
          token: storage?.getItem(TOKEN_KEY) ?? null,
          userJson: storage?.getItem(USER_KEY) ?? null,
          lastVerifiedRaw: storage?.getItem(LAST_VERIFIED_KEY) ?? null,
        }
      } catch {
        return {
          token: null,
          userJson: null,
          lastVerifiedRaw: null,
        }
      }
    },

    write(record) {
      try {
        storage?.setItem(TOKEN_KEY, record.token)
        storage?.setItem(USER_KEY, record.userJson)
        storage?.setItem(LAST_VERIFIED_KEY, record.lastVerifiedRaw)
      } catch {
        clearKeys()
      }
    },

    clear() {
      clearKeys()
    },
  }
}

export function createBrowserAdminAuthClock(): AdminAuthClock {
  return {
    now: () => Date.now(),
  }
}
