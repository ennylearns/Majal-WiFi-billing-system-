import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildCaptivePortalUrl,
  createBrowserClipboard,
  createBrowserClock,
  resolvePortalBaseUrl,
} from './browserAdapters'

describe('browserAdapters', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('writes text via injected clipboard and rejects cleanly when clipboard is unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboard = createBrowserClipboard({ clipboard: { writeText } })

    await clipboard.writeText('/interface wireguard print')
    expect(writeText).toHaveBeenCalledWith('/interface wireguard print')

    const unavailableClipboard = createBrowserClipboard({ clipboard: null })
    await expect(unavailableClipboard.writeText('test')).rejects.toThrow('Clipboard unavailable')
  })

  it('schedules timeouts and cancels them cleanly via the returned handle', () => {
    vi.useFakeTimers()
    const clock = createBrowserClock()

    const first = vi.fn()
    const cancelFirst = clock.setTimeout(first, 2500)
    cancelFirst()

    const second = vi.fn()
    clock.setTimeout(second, 2500)

    vi.advanceTimersByTime(2500)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('derives captive portal URLs from portalDomain and falls back to location.origin', () => {
    expect(resolvePortalBaseUrl({ portalDomain: 'wifi.majal.example.com/' })).toBe(
      'https://wifi.majal.example.com'
    )
    expect(
      buildCaptivePortalUrl('router-42', undefined, { portalDomain: 'wifi.majal.example.com/' })
    ).toBe('https://wifi.majal.example.com/?routerId=router-42')

    expect(
      resolvePortalBaseUrl({
        portalDomain: '',
        location: { origin: 'http://localhost:3000/' },
      })
    ).toBe('http://localhost:3000')
    expect(
      buildCaptivePortalUrl('router-42', undefined, {
        portalDomain: '',
        location: { origin: 'http://localhost:3000/' },
      })
    ).toBe('http://localhost:3000/?routerId=router-42')
  })
})
