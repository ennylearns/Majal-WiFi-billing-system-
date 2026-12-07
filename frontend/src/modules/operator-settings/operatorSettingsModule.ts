import type {
  OperatorSettings,
  OperatorSettingsModule,
  OperatorSettingsNotifier,
  OperatorSettingsSnapshot,
  OperatorSettingsTransport,
  UpdateOperatorSettingsInput,
} from './types'

export const MAX_LOGO_FILE_BYTES = 500 * 1024

export const ALLOWED_LOGO_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
] as const

export interface OperatorSettingsModuleDeps {
  transport: OperatorSettingsTransport
  notifier: OperatorSettingsNotifier
  readFileAsDataUrl?: (file: File) => Promise<string>
}

function defaultReadFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }
      reject(new Error('Failed to read logo file'))
    }
    reader.onerror = () => reject(new Error('Failed to read logo file'))
    reader.readAsDataURL(file)
  })
}

const INITIAL_SNAPSHOT: OperatorSettingsSnapshot = {
  settings: null,
  loading: true,
  saving: false,
  uploadingLogo: false,
  error: null,
  logoError: null,
}

export function createOperatorSettingsModule(
  deps: OperatorSettingsModuleDeps
): OperatorSettingsModule {
  let snapshot: OperatorSettingsSnapshot = INITIAL_SNAPSHOT
  const listeners = new Set<() => void>()
  let disposed = false
  const readFileAsDataUrl = deps.readFileAsDataUrl ?? defaultReadFileAsDataUrl

  function commit(patch: Partial<OperatorSettingsSnapshot>) {
    if (disposed) {
      return
    }
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    getSnapshot() {
      return snapshot
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async load(): Promise<OperatorSettings | null> {
      commit({ loading: true, error: null })
      try {
        const settings = await deps.transport.getSettings()
        commit({ settings, loading: false, error: null })
        return settings
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to load operator settings'
        commit({ loading: false, error: message })
        return null
      }
    },

    async updateSettings(input: UpdateOperatorSettingsInput): Promise<OperatorSettings | null> {
      commit({ saving: true, error: null })
      try {
        const updated = await deps.transport.updateSettings(input)
        commit({ settings: updated, saving: false, error: null })
        deps.notifier({ level: 'success', message: 'Settings saved' })
        return updated
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to update operator settings'
        commit({ saving: false, error: message })
        deps.notifier({ level: 'error', message })
        return null
      }
    },

    async uploadLogoFile(file: File): Promise<string | null> {
      const normalizedType = file.type.trim().toLowerCase()
      if (!(ALLOWED_LOGO_TYPES as readonly string[]).includes(normalizedType)) {
        const message = 'Unsupported logo format. Allowed: PNG, JPG, WebP, SVG'
        commit({ logoError: message })
        deps.notifier({ level: 'error', message })
        return null
      }

      if (file.size > MAX_LOGO_FILE_BYTES) {
        const message = 'Logo file exceeds 500KB limit'
        commit({ logoError: message })
        deps.notifier({ level: 'error', message })
        return null
      }

      commit({ uploadingLogo: true, logoError: null })
      try {
        const dataUrl = await readFileAsDataUrl(file)
        const result = await deps.transport.uploadLogo({
          dataUrl,
          filename: file.name,
        })
        const nextSettings = result.operator ?? (
          snapshot.settings
            ? { ...snapshot.settings, logoUrl: result.logoUrl }
            : null
        )
        commit({
          settings: nextSettings,
          uploadingLogo: false,
          logoError: null,
        })
        deps.notifier({ level: 'success', message: 'Logo uploaded' })
        return result.logoUrl
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to upload logo'
        commit({ uploadingLogo: false, logoError: message })
        deps.notifier({ level: 'error', message })
        return null
      }
    },

    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
