import { extractErrorMessage, getErrorMessage, httpClient, HttpError } from '../http'
import type { HttpClient } from '../http'
import type {
  ApiResponse,
  ConfigureHotspotPayload,
  CreateRouterData,
  ProvisionScriptResponse,
  Router,
  RouterInterface,
  RouterReadinessResponse,
} from '../../types'
import type {
  DeleteRouterOutcome,
  ProvisioningScriptPayload,
  RouterFleetTransport,
  RouterReadinessResult,
  UpdateRouterData,
} from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function assertRawEnvelopeSuccess(body: unknown, fallbackMessage: string): void {
  if (isRecord(body) && body.success === false) {
    throw new HttpError({
      status: 200,
      message: extractErrorMessage({
        data: body,
        fallbackMessage,
      }),
      payload: body,
    })
  }
}

function resolveDeleteOutcome(response: ApiResponse<unknown> & { message?: unknown }): DeleteRouterOutcome {
  if (!isRecord(response)) {
    return 'deleted'
  }
  const topMessage = typeof response.message === 'string' ? response.message : undefined
  const dataRecord = isRecord(response.data)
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

const READINESS_ERROR_FALLBACKS = {
  unconfigured: 'Hotspot or Captive Portal setup incomplete',
  tunnel_offline: 'WireGuard tunnel offline (pending setup script execution)',
  auth_failed: 'Authentication failed',
  unreachable: 'Router unreachable',
} as const

type ReadinessErrorStatus = keyof typeof READINESS_ERROR_FALLBACKS

function normalizeReadinessResponse(response: RouterReadinessResponse): RouterReadinessResult {
  const boardModel = response.boardModel ?? null
  const routerOsVersion = response.routerOsVersion ?? null
  const checksPatch = response.checks !== undefined ? { checks: response.checks } : {}

  if (response.status === 'online' || (response.success && !response.status)) {
    return {
      status: 'online',
      message: nonEmptyText(response.message) ?? 'Router online',
      ready: response.ready ?? true,
      boardModel,
      routerOsVersion,
      ...checksPatch,
    }
  }
  const errorMessage = nonEmptyText(response.error) ?? nonEmptyText(response.message)
  if (response.status && response.status in READINESS_ERROR_FALLBACKS) {
    const status = response.status as ReadinessErrorStatus
    return {
      status,
      message: errorMessage ?? READINESS_ERROR_FALLBACKS[status],
      ready: response.ready ?? false,
      boardModel,
      routerOsVersion,
      ...checksPatch,
    }
  }
  return {
    status: 'unreachable',
    message: errorMessage ?? 'Connection failed',
    ready: response.ready ?? false,
    boardModel,
    routerOsVersion,
    ...checksPatch,
  }
}

export function createHttpRouterFleetTransport(
  client: HttpClient = httpClient
): RouterFleetTransport {
  return {
    getRouters() {
      return client.requestList<Router>({
        method: 'GET',
        url: '/admin/routers',
        authenticated: true,
        fallbackMessage: 'Failed to load routers',
      })
    },

    createRouter(data: CreateRouterData) {
      return client.requestObject<Router>({
        method: 'POST',
        url: '/admin/routers',
        data,
        authenticated: true,
        fallbackMessage: 'Failed to create router',
      })
    },

    updateRouter(id: string, data: UpdateRouterData) {
      return client.requestObject<Router>({
        method: 'PUT',
        url: `/admin/routers/${encodeURIComponent(id)}`,
        data,
        authenticated: true,
        fallbackMessage: 'Failed to update router',
      })
    },

    async deleteRouter(id: string): Promise<DeleteRouterOutcome> {
      const response = await client.requestRaw<ApiResponse<unknown> & { message?: unknown }>({
        method: 'DELETE',
        url: `/admin/routers/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: 'Failed to delete router',
      })
      assertRawEnvelopeSuccess(response, 'Failed to delete router')
      return resolveDeleteOutcome(response)
    },

    async checkRouterReadiness(id: string): Promise<RouterReadinessResult> {
      try {
        const response = await client.requestRaw<RouterReadinessResponse>({
          method: 'POST',
          url: `/admin/routers/${encodeURIComponent(id)}/readiness`,
          authenticated: true,
          fallbackMessage: 'Network error',
        })
        return normalizeReadinessResponse(response)
      } catch (error) {
        return {
          status: 'unreachable',
          message: getErrorMessage(error, 'Network error'),
          ready: false,
        }
      }
    },

    async getProvisionScript(id: string): Promise<ProvisioningScriptPayload> {
      const response = await client.requestRaw<ProvisionScriptResponse>({
        method: 'GET',
        url: `/admin/routers/${encodeURIComponent(id)}/provision-script`,
        authenticated: true,
        fallbackMessage: 'Failed to load provisioning script',
      })
      assertRawEnvelopeSuccess(response, 'Failed to load provisioning script')
      const script = response?.data?.script || response?.script || ''
      if (script.trim() === '') {
        throw new Error('Empty script returned from server')
      }
      const oneLiner = response?.data?.oneLiner || response?.oneLiner || ''
      return { script, oneLiner }
    },

    getRouterInterfaces(id: string): Promise<RouterInterface[]> {
      return client.requestList<RouterInterface>({
        method: 'GET',
        url: `/admin/routers/${encodeURIComponent(id)}/interfaces`,
        authenticated: true,
        fallbackMessage: 'Failed to inspect router interfaces',
      })
    },

    configureHotspot(id: string, payload: ConfigureHotspotPayload): Promise<Router> {
      return client.requestObject<Router>({
        method: 'POST',
        url: `/admin/routers/${encodeURIComponent(id)}/configure-hotspot`,
        data: payload,
        authenticated: true,
        fallbackMessage: 'Failed to configure hotspot',
      })
    },
  }
}
