import { describe, expect, it, vi } from 'vitest'
import { createBrowserClipboard, createToastNotifier } from './browserAdapters'

describe('vouchers-admin browserAdapters', () => {
  it('writes text via injected clipboard and rejects cleanly when clipboard is unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const clipboard = createBrowserClipboard({ clipboard: { writeText } })

    await clipboard.writeText('AB23')
    expect(writeText).toHaveBeenCalledWith('AB23')

    const unavailableClipboard = createBrowserClipboard({ clipboard: null })
    await expect(unavailableClipboard.writeText('AB23')).rejects.toThrow(
      'Clipboard unavailable'
    )
  })

  it('routes success and error notices to toast handlers', () => {
    const toastApi = {
      success: vi.fn(),
      error: vi.fn(),
    }
    const notifier = createToastNotifier(toastApi)

    notifier({ level: 'success', message: 'Generated 5 vouchers' })
    notifier({ level: 'error', message: 'Failed to load vouchers' })

    expect(toastApi.success).toHaveBeenCalledWith('Generated 5 vouchers')
    expect(toastApi.error).toHaveBeenCalledWith('Failed to load vouchers')
  })
})
