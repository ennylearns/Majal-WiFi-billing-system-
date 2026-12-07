export interface OperatorSettings {
  id: string
  name: string
  slug: string
  supportPhone: string | null
  logoUrl: string | null
  freeTrialEnabled: boolean
  freeTrialDurationMinutes: number
}

export interface UpdateOperatorSettingsInput {
  name?: string
  supportPhone?: string | null
  freeTrialEnabled?: boolean
  freeTrialDurationMinutes?: number
}

export interface UploadLogoPayload {
  dataUrl: string
  filename?: string
}

export interface UploadLogoResult {
  logoUrl: string | null
  operator: OperatorSettings
}

export interface OperatorSettingsTransport {
  getSettings(): Promise<OperatorSettings>
  updateSettings(input: UpdateOperatorSettingsInput): Promise<OperatorSettings>
  uploadLogo(payload: UploadLogoPayload): Promise<UploadLogoResult>
}

export type OperatorSettingsNotice = {
  level: 'success' | 'error'
  message: string
}

export type OperatorSettingsNotifier = (notice: OperatorSettingsNotice) => void

export type OperatorSettingsSnapshot = {
  settings: OperatorSettings | null
  loading: boolean
  saving: boolean
  uploadingLogo: boolean
  error: string | null
  logoError: string | null
}

export interface OperatorSettingsModule {
  getSnapshot(): OperatorSettingsSnapshot
  subscribe(listener: () => void): () => void
  load(): Promise<OperatorSettings | null>
  updateSettings(input: UpdateOperatorSettingsInput): Promise<OperatorSettings | null>
  uploadLogoFile(file: File): Promise<string | null>
  dispose(): void
}
