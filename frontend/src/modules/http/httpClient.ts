import { extractErrorMessage, HttpError, isHttpError } from './httpError'
import type {
  HttpClient,
  HttpClientOptions,
  HttpRequestConfig,
  HttpTransportResponse,
  PaginatedList,
  PaginationMeta,
  PaymentTotals,
} from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function assertSuccessStatus(
  response: HttpTransportResponse,
  config: HttpRequestConfig,
  onUnauthorized?: () => void
): void {
  if (response.status >= 200 && response.status < 300) {
    return
  }
  if (response.status === 401 && config.authenticated === true) {
    onUnauthorized?.()
  }
  throw new HttpError({
    status: response.status,
    message: extractErrorMessage({
      data: response.data,
      fallbackMessage: config.fallbackMessage,
    }),
    payload: response.data,
  })
}

function assertEnvelopeSuccess(
  body: unknown,
  status: number,
  fallbackMessage?: string
): void {
  if (isRecord(body) && 'success' in body && body.success === false) {
    throw new HttpError({
      status,
      message: extractErrorMessage({
        data: body,
        fallbackMessage,
      }),
      payload: body,
    })
  }
}

function extractPaginatedItems<T>(payload: Record<string, unknown>): T[] {
  const candidateKeys = ['users', 'sessions', 'payments', 'data'] as const
  for (const key of candidateKeys) {
    const candidate = payload[key]
    if (Array.isArray(candidate)) {
      return candidate as T[]
    }
  }
  return []
}

function normalizePaginationMeta(raw: unknown, itemCount: number): PaginationMeta {
  if (
    isRecord(raw) &&
    typeof raw.page === 'number' &&
    typeof raw.limit === 'number' &&
    typeof raw.total === 'number' &&
    typeof raw.pages === 'number'
  ) {
    return {
      page: raw.page,
      limit: raw.limit,
      total: raw.total,
      pages: raw.pages,
    }
  }
  return {
    page: 1,
    limit: itemCount,
    total: itemCount,
    pages: 1,
  }
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const { transport, getToken, onUnauthorized } = options

  async function send(config: HttpRequestConfig): Promise<HttpTransportResponse> {
    let headers = config.headers ? { ...config.headers } : undefined
    if (config.authenticated === true) {
      const token = getToken?.()
      if (typeof token === 'string' && token.trim() !== '') {
        headers = { ...(headers ?? {}), Authorization: `Bearer ${token}` }
      }
    }

    try {
      const response = await transport({
        method: config.method,
        url: config.url,
        data: config.data,
        params: config.params,
        headers,
      })
      assertSuccessStatus(response, config, onUnauthorized)
      return response
    } catch (error) {
      if (isHttpError(error)) {
        throw error
      }
      throw new HttpError({
        message: extractErrorMessage({
          errorMessage: error instanceof Error ? error.message : undefined,
          fallbackMessage: config.fallbackMessage,
        }),
      })
    }
  }

  return {
    async requestObject<T>(config: HttpRequestConfig): Promise<T> {
      const response = await send(config)
      const body = response.data
      assertEnvelopeSuccess(body, response.status, config.fallbackMessage)
      if (isRecord(body) && 'success' in body) {
        if (body.data === undefined) {
          throw new HttpError({
            status: response.status,
            message: extractErrorMessage({
              fallbackMessage: config.fallbackMessage,
            }),
            payload: body,
          })
        }
        return body.data as T
      }
      if (body === undefined || body === null) {
        throw new HttpError({
          status: response.status,
          message: extractErrorMessage({
            fallbackMessage: config.fallbackMessage,
          }),
          payload: body,
        })
      }
      return body as T
    },

    async requestList<T>(config: HttpRequestConfig): Promise<T[]> {
      const response = await send(config)
      const body = response.data
      if (Array.isArray(body)) {
        return body as T[]
      }
      assertEnvelopeSuccess(body, response.status, config.fallbackMessage)
      if (isRecord(body) && Array.isArray(body.data)) {
        return body.data as T[]
      }
      return []
    },

    async requestPaginated<T, TTotals = PaymentTotals>(
      config: HttpRequestConfig
    ): Promise<PaginatedList<T, TTotals>> {
      const response = await send(config)
      const body = response.data
      assertEnvelopeSuccess(body, response.status, config.fallbackMessage)

      const topLevelTotals = isRecord(body) ? (body.totals as TTotals | undefined) : undefined
      let payload: Record<string, unknown>

      if (isRecord(body) && 'success' in body) {
        if (!isRecord(body.data)) {
          throw new HttpError({
            status: response.status,
            message: extractErrorMessage({
              fallbackMessage: config.fallbackMessage,
            }),
            payload: body,
          })
        }
        payload = body.data
      } else if (isRecord(body)) {
        payload = body
      } else {
        throw new HttpError({
          status: response.status,
          message: extractErrorMessage({
            fallbackMessage: config.fallbackMessage,
          }),
          payload: body,
        })
      }

      const items = extractPaginatedItems<T>(payload)
      const pagination = normalizePaginationMeta(payload.pagination, items.length)
      const totals = (payload.totals as TTotals | undefined) ?? topLevelTotals

      return totals !== undefined
        ? { items, pagination, totals }
        : { items, pagination }
    },

    async requestRaw<T>(config: HttpRequestConfig): Promise<T> {
      const response = await send(config)
      return response.data as T
    },
  }
}
