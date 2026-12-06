export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface HttpRequestConfig {
  method: HttpMethod
  url: string
  data?: unknown
  params?: Record<string, unknown>
  headers?: Record<string, string>
  authenticated?: boolean
  fallbackMessage?: string
}

export interface HttpTransportRequest {
  method: HttpMethod
  url: string
  data?: unknown
  params?: Record<string, unknown>
  headers?: Record<string, string>
}

export interface HttpTransportResponse {
  status: number
  data: unknown
}

export type HttpTransport = (request: HttpTransportRequest) => Promise<HttpTransportResponse>

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  pages: number
}

export interface PaymentTotals {
  revenue: number
  count: number
  pending: number
  failed: number
}

export interface PaginatedList<T, TTotals = PaymentTotals> {
  items: T[]
  pagination: PaginationMeta
  totals?: TTotals
}

export interface HttpClientOptions {
  transport: HttpTransport
  getToken?: () => string | null | undefined
  onUnauthorized?: () => void
}

export interface HttpClient {
  requestObject<T>(config: HttpRequestConfig): Promise<T>
  requestList<T>(config: HttpRequestConfig): Promise<T[]>
  requestPaginated<T, TTotals = PaymentTotals>(
    config: HttpRequestConfig
  ): Promise<PaginatedList<T, TTotals>>
  requestEnvelope<T>(config: HttpRequestConfig): Promise<T>
  requestRaw<T>(config: HttpRequestConfig): Promise<T>
}
