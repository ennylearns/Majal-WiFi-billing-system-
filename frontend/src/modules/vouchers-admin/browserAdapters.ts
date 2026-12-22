import toast from 'react-hot-toast'
import type { VouchersAdminClipboard, VouchersAdminNotifier } from './types'

export interface BrowserClipboardOptions {
  clipboard?: VouchersAdminClipboard | null
}

export interface ToastApi {
  success: (message: string) => unknown
  error: (message: string) => unknown
}

export function createBrowserClipboard(
  options?: BrowserClipboardOptions
): VouchersAdminClipboard {
  return {
    async writeText(text) {
      const target =
        options && 'clipboard' in options
          ? options.clipboard
          : typeof navigator !== 'undefined'
            ? navigator.clipboard
            : undefined
      if (!target?.writeText) {
        throw new Error('Clipboard unavailable')
      }
      await target.writeText(text)
    },
  }
}

export function createToastNotifier(
  toastApi: ToastApi = toast
): VouchersAdminNotifier {
  return (notice) => {
    if (notice.level === 'success') {
      toastApi.success(notice.message)
      return
    }
    toastApi.error(notice.message)
  }
}
