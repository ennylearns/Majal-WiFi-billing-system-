import type { RouterFleetClipboard, RouterFleetClock } from './types'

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
