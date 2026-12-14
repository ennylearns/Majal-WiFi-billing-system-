import {
  createAdminAuthModule,
  createBrowserAdminAuthClock,
  createBrowserAdminAuthStorage,
  createHttpAdminAuthTransport,
} from '../modules/admin-auth'
import type {
  AdminAuthClock,
  AdminAuthModule,
  AdminAuthStorage,
} from '../modules/admin-auth'
import {
  createAdminEndpoints,
  createAxiosTransport,
  createHttpClient,
} from '../modules/http'
import type {
  AdminEndpoints,
  HttpClient,
  HttpTransport,
} from '../modules/http'

const API_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
    ? import.meta.env.VITE_API_URL
    : '/api'

export interface CreateRuntimeOptions {
  transport: HttpTransport
  storage: AdminAuthStorage
  clock: AdminAuthClock
}

export interface FrontendRuntime {
  httpClient: HttpClient
  adminAuth: AdminAuthModule
  adminEndpoints: AdminEndpoints
}

export function createRuntime({
  transport,
  storage,
  clock,
}: CreateRuntimeOptions): FrontendRuntime {
  const adminAuthRef: { current?: AdminAuthModule } = {}

  const httpClient = createHttpClient({
    transport,
    getToken: () => adminAuthRef.current?.getToken() ?? null,
    onUnauthorized: () => adminAuthRef.current?.handleUnauthorized(),
  })

  const adminAuth = createAdminAuthModule({
    transport: createHttpAdminAuthTransport(httpClient),
    storage,
    clock,
  })

  adminAuthRef.current = adminAuth

  const adminEndpoints = createAdminEndpoints(httpClient)

  return {
    httpClient,
    adminAuth,
    adminEndpoints,
  }
}

export function createBrowserRuntime(): FrontendRuntime {
  return createRuntime({
    transport: createAxiosTransport(API_BASE_URL),
    storage: createBrowserAdminAuthStorage(),
    clock: createBrowserAdminAuthClock(),
  })
}

export const defaultRuntime = createBrowserRuntime()
export const httpClient = defaultRuntime.httpClient
export const adminAuth = defaultRuntime.adminAuth
export const adminEndpoints = defaultRuntime.adminEndpoints

export { RuntimeProvider, useRuntime } from './RuntimeProvider'
export type { RuntimeProviderProps } from './RuntimeProvider'
