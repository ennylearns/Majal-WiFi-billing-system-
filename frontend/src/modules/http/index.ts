import { createAdminEndpoints } from './adminEndpoints'
import { createAxiosTransport } from './axiosTransport'
import { createBrowserTokenProvider, createBrowserUnauthorizedHandler } from './browserAdapters'
import { createHttpClient } from './httpClient'

export { createAdminEndpoints } from './adminEndpoints'
export type {
  ActionMessageResult,
  AdminEndpoints,
  AdminLoginCredentials,
  AdminLoginResult,
  CreatePlanPayload,
  TerminateUserSessionsResult,
  ToggleUserActiveResult,
} from './adminEndpoints'
export { createAxiosTransport } from './axiosTransport'
export {
  AUTH_STORAGE_KEYS,
  createBrowserTokenProvider,
  createBrowserUnauthorizedHandler,
} from './browserAdapters'
export type { BrowserUnauthorizedHandlerOptions, StorageLike } from './browserAdapters'
export { createHttpClient } from './httpClient'
export {
  extractErrorMessage,
  getErrorMessage,
  HttpError,
  isHttpError,
  isRecord,
  readNonEmptyString,
} from './httpError'
export type { ExtractErrorMessageInput, HttpErrorOptions } from './httpError'
export type {
  HttpClient,
  HttpClientOptions,
  HttpMethod,
  HttpRequestConfig,
  HttpTransport,
  HttpTransportRequest,
  HttpTransportResponse,
  PaginatedList,
  PaginationMeta,
  PaymentTotals,
} from './types'

const API_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
    ? import.meta.env.VITE_API_URL
    : '/api'

export const httpClient = createHttpClient({
  transport: createAxiosTransport(API_BASE_URL),
  getToken: createBrowserTokenProvider(),
  onUnauthorized: createBrowserUnauthorizedHandler(),
})

export const adminEndpoints = createAdminEndpoints(httpClient)
