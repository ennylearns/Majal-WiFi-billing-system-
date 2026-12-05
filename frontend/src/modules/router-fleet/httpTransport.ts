import { adminAPI } from '../../services/api'
import type {
  ApiResponse,
  ConfigureHotspotPayload,
  CreateRouterData,
  ProvisionScriptResponse,
  Router,
  RouterInterface,
  TestConnectionResponse,
} from '../../types'
import type {
  DeleteRouterOutcome,
  ProvisioningScriptPayload,
  RouterFleetTransport,
  TunnelDiagnosticResult,
  UpdateRouterData,
} from './types'

export type RouterFleetAdminApi = {
  getRouters: () => Promise<ApiResponse<Router[]> | Router[]>
  createRouter: (data: CreateRouterData) => Promise<ApiResponse<Router> | Router>
  updateRouter: (id: string, data: UpdateRouterData) => Promise<ApiResponse<Router> | Router>
  deleteRouter: (
    id: string
  ) => Promise<ApiResponse<unknown> & { message?: unknown }>
  testRouterConnection: (id: string) => Promise<TestConnectionResponse>
  getProvisionScript: (id: string) => Promise<ProvisionScriptResponse>
  getRouterInterfaces: (id: string) => Promise<ApiResponse<RouterInterface[]> | RouterInterface[]>
  configureHotspot: (
    id: string,
    payload: ConfigureHotspotPayload
  ) => Promise<ApiResponse<Router> | Router>
}

function getAxiosResponse(error: unknown): { status?: number; data?: unknown } | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'response' in error &&
    typeof (error as { response?: unknown }).response === 'object' &&
    (error as { response?: unknown }).response !== null
  ) {
    return (error as { response: { status?: number; data?: unknown } }).response
  }
  return null
}

function readEnvelopeErrorMessage(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) {
    return undefined
  }
  const record = data as { error?: unknown; errors?: unknown }
  if (typeof record.error === 'string' && record.error.trim() !== '') {
    return record.error
  }
  if (Array.isArray(record.errors) && record.errors.length > 0) {
    const first = record.errors[0] as { msg?: unknown } | undefined
    if (typeof first?.msg === 'string' && first.msg.trim() !== '') {
      return first.msg
    }
  }
  return undefined
}

function extractError(error: unknown, fallbackMessage: string): Error {
  const response = getAxiosResponse(error)
  const responseMessage = readEnvelopeErrorMessage(response?.data)
  if (responseMessage) {
    return new Error(responseMessage)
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
    throw new Error(readEnvelopeErrorMessage(response) || fallbackMessage)
  }
  return response?.data ?? []
}

function unwrapObjectEnvelope<T>(response: ApiResponse<T> | T, fallbackMessage: string): T {
  if (typeof response === 'object' && response !== null && 'success' in response) {
    const envelope = response as ApiResponse<T>
    if (envelope.success === false) {
      throw new Error(readEnvelopeErrorMessage(envelope) || fallbackMessage)
    }
    if (envelope.data === undefined) {
      throw new Error(fallbackMessage)
    }
    return envelope.data
  }
  return response as T
}

function resolveDeleteOutcome(response: ApiResponse<unknown> & { message?: unknown }): DeleteRouterOutcome {
  const topMessage = typeof response.message === 'string' ? response.message : undefined
  const dataRecord =
    typeof response.data === 'object' && response.data !== null
      ? (response.data as { message?: unknown; isActive?: unknown })
      : undefined
  const dataMessage = typeof dataRecord?.message === 'string' ? dataRecord.message : undefined

  if (
    (topMessage && /deactivat/i.test(topMessage)) ||
    (dataMessage && /deactivat/i.test(dataMessage)) ||
    dataRecord?.isActive === false
  ) {
    return 'deactivated'
  }
  return 'deleted'
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

const DIAGNOSTIC_ERROR_FALLBACKS = {
  tunnel_offline: 'WireGuard tunnel offline (pending setup script execution)',
  auth_failed: 'Authentication failed',
  unreachable: 'Router unreachable',
} as const

type DiagnosticErrorStatus = keyof typeof DIAGNOSTIC_ERROR_FALLBACKS

function normalizeDiagnosticResponse(response: TestConnectionResponse): TunnelDiagnosticResult {
  if (response.status === 'online' || (response.success && !response.status)) {
    return {
      status: 'online',
      message: nonEmptyText(response.message) ?? 'Router online',
    }
  }
  const errorMessage = nonEmptyText(response.error) ?? nonEmptyText(response.message)
  if (response.status && response.status in DIAGNOSTIC_ERROR_FALLBACKS) {
    const status = response.status as DiagnosticErrorStatus
    return {
      status,
      message: errorMessage ?? DIAGNOSTIC_ERROR_FALLBACKS[status],
    }
  }
  return {
    status: 'unreachable',
    message: errorMessage ?? 'Connection failed',
  }
}

export function createHttpRouterFleetTransport(
  api: RouterFleetAdminApi = adminAPI
): RouterFleetTransport {
  return {
    async getRouters() {
      try {
        const response = await api.getRouters()
        return unwrapListEnvelope(response, 'Failed to load routers')
      } catch (error) {
        throw extractError(error, 'Failed to load routers')
      }
    },

    async createRouter(data: CreateRouterData) {
      try {
        const response = await api.createRouter(data)
        return unwrapObjectEnvelope(response, 'Failed to create router')
      } catch (error) {
        throw extractError(error, 'Failed to create router')
      }
    },

    async updateRouter(id: string, data: UpdateRouterData) {
      try {
        const response = await api.updateRouter(id, data)
        return unwrapObjectEnvelope(response, 'Failed to update router')
      } catch (error) {
        throw extractError(error, 'Failed to update router')
      }
    },

    async deleteRouter(id: string): Promise<DeleteRouterOutcome> {
      try {
        const response = await api.deleteRouter(id)
        if (response && response.success === false) {
          throw new Error(readEnvelopeErrorMessage(response) || 'Failed to delete router')
        }
        return resolveDeleteOutcome(response)
      } catch (error) {
        throw extractError(error, 'Failed to delete router')
      }
    },

    async testRouterConnection(id: string): Promise<TunnelDiagnosticResult> {
      try {
        const response = await api.testRouterConnection(id)
        return normalizeDiagnosticResponse(response)
      } catch (error) {
        return {
          status: 'unreachable',
          message: extractError(error, 'Network error').message,
        }
      }
    },

    async getProvisionScript(id: string): Promise<ProvisioningScriptPayload> {
      try {
        const response = await api.getProvisionScript(id)
        if (response && response.success === false) {
          throw new Error(
            readEnvelopeErrorMessage(response) || 'Failed to load provisioning script'
          )
        }
        const script = response?.data?.script || response?.script || ''
        if (script.trim() === '') {
          throw new Error('Empty script returned from server')
        }
        const oneLiner = response?.data?.oneLiner || response?.oneLiner || ''
        return { script, oneLiner }
      } catch (error) {
        throw extractError(error, 'Failed to load provisioning script')
      }
    },

    async getRouterInterfaces(id: string): Promise<RouterInterface[]> {
      try {
        const response = await api.getRouterInterfaces(id)
        return unwrapListEnvelope(response, 'Failed to inspect router interfaces')
      } catch (error) {
        throw extractError(error, 'Failed to inspect router interfaces')
      }
    },

    async configureHotspot(id: string, payload: ConfigureHotspotPayload): Promise<Router> {
      try {
        const response = await api.configureHotspot(id, payload)
        return unwrapObjectEnvelope(response, 'Failed to configure hotspot')
      } catch (error) {
        throw extractError(error, 'Failed to configure hotspot')
      }
    },
  }
}
