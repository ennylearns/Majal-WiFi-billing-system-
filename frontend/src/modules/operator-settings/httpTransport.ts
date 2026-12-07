import type { HttpClient } from '../http'
import type {
  OperatorSettings,
  OperatorSettingsTransport,
  UpdateOperatorSettingsInput,
  UploadLogoPayload,
  UploadLogoResult,
} from './types'

export function createHttpOperatorSettingsTransport(
  client: HttpClient
): OperatorSettingsTransport {
  return {
    getSettings() {
      return client.requestObject<OperatorSettings>({
        method: 'GET',
        url: '/admin/settings',
        authenticated: true,
        fallbackMessage: 'Failed to load operator settings',
      })
    },

    updateSettings(input: UpdateOperatorSettingsInput) {
      return client.requestObject<OperatorSettings>({
        method: 'PUT',
        url: '/admin/settings',
        data: input,
        authenticated: true,
        fallbackMessage: 'Failed to update operator settings',
      })
    },

    uploadLogo(payload: UploadLogoPayload) {
      return client.requestObject<UploadLogoResult>({
        method: 'POST',
        url: '/admin/settings/logo',
        data: payload,
        authenticated: true,
        fallbackMessage: 'Failed to upload logo',
      })
    },
  }
}
