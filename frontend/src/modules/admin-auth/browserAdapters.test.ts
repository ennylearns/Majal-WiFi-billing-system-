import { describe, expect, it, vi } from 'vitest'
import {
  ADMIN_AUTH_STORAGE_KEYS,
  createBrowserAdminAuthClock,
  createBrowserAdminAuthStorage,
} from './browserAdapters'
import type { StorageLike } from './types'

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  snapshot: () => Record<string, string>
} {
  const store = new Map<string, string>(Object.entries(initial))
  return {
    getItem(key) {
      return store.get(key) ?? null
    },
    setItem(key, value) {
      store.set(key, value)
    },
    removeItem(key) {
      store.delete(key)
    },
    snapshot() {
      return Object.fromEntries(store.entries())
    },
  }
}

describe('browserAdapters', () => {
  it('defines ADMIN_AUTH_STORAGE_KEYS and reads, writes, and clears all three keys atomically', () => {
    expect(ADMIN_AUTH_STORAGE_KEYS).toEqual(['auth_token', 'user', 'last_token_verified'])

    const backing = createMemoryStorage({ unrelated_pref: 'keep-me' })
    const storage = createBrowserAdminAuthStorage(backing)

    expect(storage.read()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    })

    storage.write({
      token: 'tok-123',
      userJson: '{"id":"admin-1","role":"ADMIN"}',
      lastVerifiedRaw: '1700000000000',
    })

    expect(backing.snapshot()).toEqual({
      unrelated_pref: 'keep-me',
      auth_token: 'tok-123',
      user: '{"id":"admin-1","role":"ADMIN"}',
      last_token_verified: '1700000000000',
    })

    expect(storage.read()).toEqual({
      token: 'tok-123',
      userJson: '{"id":"admin-1","role":"ADMIN"}',
      lastVerifiedRaw: '1700000000000',
    })

    storage.clear()

    expect(backing.snapshot()).toEqual({ unrelated_pref: 'keep-me' })
  })

  it('falls back safely when StorageLike throws on getItem, setItem, or removeItem', () => {
    const throwingReadStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError')
      },
      setItem: vi.fn(),
      removeItem: vi.fn(),
    }

    expect(createBrowserAdminAuthStorage(throwingReadStorage).read()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    })

    const removedKeys: string[] = []
    let setCalls = 0
    const throwingWriteStorage: StorageLike = {
      getItem: () => null,
      setItem() {
        setCalls += 1
        if (setCalls === 2) {
          throw new Error('QuotaExceededError')
        }
      },
      removeItem(key) {
        removedKeys.push(key)
      },
    }

    expect(() =>
      createBrowserAdminAuthStorage(throwingWriteStorage).write({
        token: 'tok-1',
        userJson: '{"id":"1"}',
        lastVerifiedRaw: '100',
      })
    ).not.toThrow()
    expect(removedKeys).toEqual(['auth_token', 'user', 'last_token_verified'])

    const attemptedRemovals: string[] = []
    const throwingRemoveStorage: StorageLike = {
      getItem: () => null,
      setItem: vi.fn(),
      removeItem(key) {
        attemptedRemovals.push(key)
        throw new Error('Storage disabled')
      },
    }

    expect(() => createBrowserAdminAuthStorage(throwingRemoveStorage).clear()).not.toThrow()
    expect(attemptedRemovals).toEqual(['auth_token', 'user', 'last_token_verified'])
  })

  it('creates a clock adapter returning current epoch milliseconds', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000001234)
    const clock = createBrowserAdminAuthClock()

    expect(clock.now()).toBe(1700000001234)
    vi.restoreAllMocks()
  })
})
