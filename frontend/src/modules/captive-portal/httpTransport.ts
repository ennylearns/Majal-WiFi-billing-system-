import { publicAPI } from '../../services/api'
import type { ApiResponse } from '../../types'
import type { CaptivePortalTransport } from './types'

type CaptivePortalPublicApi = Pick<typeof publicAPI, 'getRouters' | 'getPlans'>

function extractError(error: unknown, fallbackMessage: string): Error {
  if (
    typeof error === 'object' &&
    error !== null &&
    'response' in error &&
    typeof (error as { response?: unknown }).response === 'object' &&
    (error as { response?: unknown }).response !== null
  ) {
    const data = (error as { response: { data?: unknown } }).response.data
    if (
      typeof data === 'object' &&
      data !== null &&
      'error' in data &&
      typeof (data as { error?: unknown }).error === 'string' &&
      (data as { error: string }).error.trim() !== ''
    ) {
      return new Error((data as { error: string }).error)
    }
  }
  if (error instanceof Error) {
    return error
  }
  return new Error(fallbackMessage)
}

function unwrapListEnvelope<T>(response: ApiResponse<T[]> | T[], fallbackMessage: string): T[] {
  if (Array.isArray(response)) {
    return response
  }
  if (response && response.success === false) {
    throw new Error(response.error || fallbackMessage)
  }
  return response?.data ?? []
}

export function createHttpCaptivePortalTransport(
  api: CaptivePortalPublicApi = publicAPI
): CaptivePortalTransport {
  return {
    async getRouters() {
      try {
        const response = await api.getRouters()
        return unwrapListEnvelope(response, 'Failed to load routers')
      } catch (error) {
        throw extractError(error, 'Failed to load routers')
      }
    },

    async getPlans() {
      try {
        const response = await api.getPlans()
        return unwrapListEnvelope(response, 'Failed to load plans')
      } catch (error) {
        throw extractError(error, 'Failed to load plans')
      }
    },
  }
}
