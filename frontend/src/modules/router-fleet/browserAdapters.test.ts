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
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('writes text via navigator.clipboard and rejects cleanly when clipboard is unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const clipboard = createBrowserClipboard()
    await clipboard.writeText('/interface wireguard print')
    expect(writeText).toHaveBeenCalledWith('/interface wireguard print')

    vi.stubGlobal('navigator', {})
    await expect(clipboard.writeText('test')).rejects.toThrow('Clipboard unavailable')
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

  it('derives captive portal URLs from VITE_PORTAL_DOMAIN and falls back to window.location.origin', () => {
    vi.stubEnv('VITE_PORTAL_DOMAIN', 'wifi.majal.example.com/')
    expect(resolvePortalBaseUrl()).toBe('https://wifi.majal.example.com')
    expect(buildCaptivePortalUrl('router-42')).toBe(
      'https://wifi.majal.example.com/?routerId=router-42'
    )

    vi.stubEnv('VITE_PORTAL_DOMAIN', '')
    vi.stubGlobal('window', { location: { origin: 'http://localhost:3000/' } })
    expect(resolvePortalBaseUrl()).toBe('http://localhost:3000')
    expect(buildCaptivePortalUrl('router-42')).toBe('http://localhost:3000/?routerId=router-42')
  })
})
