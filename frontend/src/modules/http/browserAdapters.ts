export const AUTH_STORAGE_KEYS = ['auth_token', 'user', 'last_token_verified'] as const

export interface StorageLike {
  getItem(key: string): string | null
  removeItem(key: string): void
}

export interface BrowserUnauthorizedHandlerOptions {
  storage?: StorageLike
  redirect?: (url: string) => void
  loginPath?: string
}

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

export function createBrowserTokenProvider(
  storage: StorageLike | undefined = resolveDefaultStorage()
): () => string | null {
  return () => {
    try {
      return storage?.getItem('auth_token') ?? null
    } catch {
      return null
    }
  }
}

export function createBrowserUnauthorizedHandler(
  options: BrowserUnauthorizedHandlerOptions = {}
): () => void {
  const storage = options.storage ?? resolveDefaultStorage()
  const redirect =
    options.redirect ??
    ((url: string) => {
      if (typeof window !== 'undefined') {
        window.location.href = url
      }
    })
  const loginPath = options.loginPath ?? '/admin/login'

  return () => {
    try {
      for (const key of AUTH_STORAGE_KEYS) {
        storage?.removeItem(key)
      }
    } catch {
    }
    redirect(loginPath)
  }
}
