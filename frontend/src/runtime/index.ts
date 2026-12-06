import {
  createAdminAuthModule,
  createBrowserAdminAuthClock,
  createBrowserAdminAuthStorage,
  createHttpAdminAuthTransport,
} from '../modules/admin-auth'
import type { AdminAuthModule } from '../modules/admin-auth'
import {
  createAdminEndpoints,
  createAxiosTransport,
  createHttpClient,
} from '../modules/http'

const API_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
    ? import.meta.env.VITE_API_URL
    : '/api'

let adminAuthRef: AdminAuthModule | undefined

export const httpClient = createHttpClient({
  transport: createAxiosTransport(API_BASE_URL),
  getToken: () => adminAuthRef?.getToken() ?? null,
  onUnauthorized: () => adminAuthRef?.handleUnauthorized(),
})

export const adminAuth: AdminAuthModule = createAdminAuthModule({
  transport: createHttpAdminAuthTransport(httpClient),
  storage: createBrowserAdminAuthStorage(),
  clock: createBrowserAdminAuthClock(),
})

adminAuthRef = adminAuth

export const adminEndpoints = createAdminEndpoints(httpClient)
