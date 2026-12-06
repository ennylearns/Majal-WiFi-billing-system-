import type { User } from '../../types'
import type { HttpClient } from '../http/types'
import type { AdminAuthTransport, AdminLoginCredentials, AdminLoginResult } from './types'

export function createHttpAdminAuthTransport(client: HttpClient): AdminAuthTransport {
  return {
    login(credentials: AdminLoginCredentials): Promise<AdminLoginResult> {
      return client.requestObject<AdminLoginResult>({
        method: 'POST',
        url: '/auth/admin/login',
        data: credentials,
        authenticated: false,
        fallbackMessage: 'Login failed',
      })
    },

    getProfile(): Promise<User> {
      return client.requestObject<User>({
        method: 'GET',
        url: '/auth/me',
        authenticated: true,
        fallbackMessage: 'Failed to load profile',
      })
    },
  }
}
