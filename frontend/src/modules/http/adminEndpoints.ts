import type {
  DashboardStats,
  HealthCheckResponse,
  MacBinding,
  Payment,
  Plan,
  Router,
  Session,
  User,
} from '../../types'
import { extractErrorMessage, HttpError } from './httpError'
import type { HttpClient, HttpRequestConfig, PaginatedList } from './types'

export interface AdminLoginCredentials {
  email: string
  password: string
}

export interface AdminLoginResult {
  user: User
  token: string
}

export interface TerminateUserSessionsResult {
  terminatedCount: number
  message: string
}

export interface ToggleUserActiveResult {
  isActive: boolean
  user?: User
  message: string
}

export interface ActionMessageResult {
  message: string
}

export type CreatePlanPayload = Omit<Plan, 'id' | 'createdAt' | 'updatedAt' | 'isActive'>

export interface AdminEndpoints {
  login(data: AdminLoginCredentials): Promise<AdminLoginResult>
  getProfile(): Promise<User>
  getDashboardStats(): Promise<DashboardStats>
  getUsers(params?: { page?: number; limit?: number; search?: string }): Promise<PaginatedList<User>>
  getUserSessions(userId: string): Promise<Session[]>
  terminateUserSessions(userId: string): Promise<TerminateUserSessionsResult>
  toggleUserActive(userId: string): Promise<ToggleUserActiveResult>
  getUserMacBindings(userId: string): Promise<MacBinding[]>
  getPlans(): Promise<Plan[]>
  createPlan(data: CreatePlanPayload): Promise<Plan>
  updatePlan(id: string, data: Partial<Plan>): Promise<Plan>
  deletePlan(id: string): Promise<ActionMessageResult>
  getSessions(params?: {
    page?: number
    limit?: number
    status?: string
  }): Promise<PaginatedList<Session>>
  terminateSession(id: string): Promise<ActionMessageResult>
  getPayments(params?: {
    page?: number
    limit?: number
    status?: string
  }): Promise<PaginatedList<Payment>>
  getRouters(): Promise<Router[]>
  getHealth(): Promise<HealthCheckResponse>
}

interface ActionEnvelope {
  success?: boolean
  error?: unknown
  errors?: unknown
  message?: unknown
}

async function requestActionEnvelope<T extends ActionEnvelope>(
  client: HttpClient,
  config: HttpRequestConfig
): Promise<T> {
  const response = await client.requestRaw<T>(config)
  if (typeof response === 'object' && response !== null && response.success === false) {
    throw new HttpError({
      status: 200,
      message: extractErrorMessage({
        data: response,
        fallbackMessage: config.fallbackMessage,
      }),
      payload: response,
    })
  }
  return response
}

export function createAdminEndpoints(client: HttpClient): AdminEndpoints {
  return {
    login(data) {
      return client.requestObject<AdminLoginResult>({
        method: 'POST',
        url: '/auth/admin/login',
        data,
        authenticated: false,
        fallbackMessage: 'Login failed',
      })
    },

    getProfile() {
      return client.requestObject<User>({
        method: 'GET',
        url: '/auth/me',
        authenticated: true,
        fallbackMessage: 'Failed to load profile',
      })
    },

    getDashboardStats() {
      return client.requestObject<DashboardStats>({
        method: 'GET',
        url: '/admin/dashboard',
        authenticated: true,
        fallbackMessage: 'Failed to load dashboard stats',
      })
    },

    getUsers(params) {
      return client.requestPaginated<User>({
        method: 'GET',
        url: '/admin/users',
        params,
        authenticated: true,
        fallbackMessage: 'Failed to load users',
      })
    },

    getUserSessions(userId) {
      return client.requestList<Session>({
        method: 'GET',
        url: `/admin/users/${encodeURIComponent(userId)}/sessions`,
        authenticated: true,
        fallbackMessage: 'Failed to load session history',
      })
    },

    async terminateUserSessions(userId) {
      const response = await requestActionEnvelope<
        ActionEnvelope & { terminatedCount?: unknown }
      >(client, {
        method: 'POST',
        url: `/admin/users/${encodeURIComponent(userId)}/terminate-sessions`,
        authenticated: true,
        fallbackMessage: 'Failed to terminate active sessions',
      })
      const terminatedCount =
        typeof response.terminatedCount === 'number' ? response.terminatedCount : 0
      const message =
        typeof response.message === 'string' && response.message.trim() !== ''
          ? response.message
          : `${terminatedCount} active session(s) terminated`
      return { terminatedCount, message }
    },

    async toggleUserActive(userId) {
      const response = await requestActionEnvelope<
        ActionEnvelope & { isActive?: unknown; data?: User }
      >(client, {
        method: 'POST',
        url: `/admin/users/${encodeURIComponent(userId)}/toggle-active`,
        authenticated: true,
        fallbackMessage: 'Failed to update user status',
      })
      const isActive =
        typeof response.isActive === 'boolean'
          ? response.isActive
          : Boolean(response.data?.isActive)
      const message =
        typeof response.message === 'string' && response.message.trim() !== ''
          ? response.message
          : `User ${isActive ? 'activated' : 'deactivated'} successfully`
      return {
        isActive,
        user: response.data,
        message,
      }
    },

    getUserMacBindings(userId) {
      return client.requestList<MacBinding>({
        method: 'GET',
        url: `/admin/users/${encodeURIComponent(userId)}/mac-bindings`,
        authenticated: true,
        fallbackMessage: 'Failed to load MAC bindings',
      })
    },

    getPlans() {
      return client.requestList<Plan>({
        method: 'GET',
        url: '/admin/plans',
        authenticated: true,
        fallbackMessage: 'Failed to load plans',
      })
    },

    createPlan(data) {
      return client.requestObject<Plan>({
        method: 'POST',
        url: '/admin/plans',
        data,
        authenticated: true,
        fallbackMessage: 'Failed to create plan',
      })
    },

    updatePlan(id, data) {
      return client.requestObject<Plan>({
        method: 'PUT',
        url: `/admin/plans/${encodeURIComponent(id)}`,
        data,
        authenticated: true,
        fallbackMessage: 'Failed to update plan',
      })
    },

    async deletePlan(id) {
      const response = await requestActionEnvelope<ActionEnvelope>(client, {
        method: 'DELETE',
        url: `/admin/plans/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: 'Failed to delete plan',
      })
      const message =
        typeof response.message === 'string' && response.message.trim() !== ''
          ? response.message
          : 'Plan deleted successfully'
      return { message }
    },

    getSessions(params) {
      return client.requestPaginated<Session>({
        method: 'GET',
        url: '/admin/sessions',
        params,
        authenticated: true,
        fallbackMessage: 'Failed to load sessions',
      })
    },

    async terminateSession(id) {
      const response = await requestActionEnvelope<ActionEnvelope>(client, {
        method: 'POST',
        url: `/admin/sessions/${encodeURIComponent(id)}/terminate`,
        authenticated: true,
        fallbackMessage: 'Failed to disconnect session',
      })
      const message =
        typeof response.message === 'string' && response.message.trim() !== ''
          ? response.message
          : 'Session terminated successfully'
      return { message }
    },

    getPayments(params) {
      return client.requestPaginated<Payment>({
        method: 'GET',
        url: '/admin/payments',
        params,
        authenticated: true,
        fallbackMessage: 'Failed to load payments',
      })
    },

    getRouters() {
      return client.requestList<Router>({
        method: 'GET',
        url: '/admin/routers',
        authenticated: true,
        fallbackMessage: 'Failed to load routers',
      })
    },

    getHealth() {
      return client.requestRaw<HealthCheckResponse>({
        method: 'GET',
        url: '/admin/health',
        authenticated: true,
        fallbackMessage: 'Failed to fetch system health',
      })
    },
  }
}
