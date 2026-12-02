import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBrowserClipboard, createBrowserClock } from './browserAdapters'

describe('browserAdapters', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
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
})
