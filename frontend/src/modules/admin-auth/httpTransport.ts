import type { User } from '../../types'
import type { HttpClient } from '../http/types'
import type {
  AdminAuthTransport,
  AdminLoginCredentials,
  AdminLoginResult,
  OperatorSignupInput,
  OperatorSignupResult,
} from './types'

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

    async signup(input: OperatorSignupInput): Promise<OperatorSignupResult> {
      return client.requestObject<OperatorSignupResult>({
        method: 'POST',
        url: '/auth/operator/signup',
        data: input,
        authenticated: false,
        fallbackMessage: 'Signup failed',
      })
    },

    async forgotPassword(email: string): Promise<{ message?: string }> {
      const response = await client.requestEnvelope<{ message?: string }>({
        method: 'POST',
        url: '/auth/forgot-password',
        data: { email },
        authenticated: false,
        fallbackMessage: 'Failed to send reset link',
      })
      return { message: typeof response.message === 'string' ? response.message : undefined }
    },

    async resetPassword(token: string, password: string): Promise<{ message?: string }> {
      const response = await client.requestEnvelope<{ message?: string }>({
        method: 'POST',
        url: '/auth/reset-password',
        data: { token, password },
        authenticated: false,
        fallbackMessage: 'Failed to reset password',
      })
      return { message: typeof response.message === 'string' ? response.message : undefined }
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
