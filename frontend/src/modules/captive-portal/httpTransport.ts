import { publicAPI } from '../../services/api'
import type {
  ApiResponse,
  Payment,
  PaymentRequest,
  StartTrialRequest,
  StartTrialResponse,
  TrialStatus,
} from '../../types'
import type {
  CaptivePortalTransport,
  ConnectResult,
  NormalizedPaymentStatus,
  PaymentInitiateOutcome,
  TrialStartOutcome,
} from './types'

type CaptivePortalPublicApi = Pick<
  typeof publicAPI,
  | 'getRouters'
  | 'getPlans'
  | 'getTrialStatus'
  | 'startTrial'
  | 'makePayment'
  | 'getPaymentStatus'
  | 'connect'
>

const MOCK_BACHS_URL_PREFIX = 'https://checkout.bachs.io/mock/'

const PAYMENT_STATUS_MAP: Record<string, Payment['status']> = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

type CooldownPayload = {
  error?: unknown
  inCooldown?: unknown
  remainingHours?: unknown
  remainingMinutes?: unknown
  remainingSeconds?: unknown
  cooldownEndsAt?: unknown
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

function extractError(error: unknown, fallbackMessage: string): Error {
  const response = getAxiosResponse(error)
  const data = response?.data
  if (
    typeof data === 'object' &&
    data !== null &&
    'error' in data &&
    typeof (data as { error?: unknown }).error === 'string' &&
    (data as { error: string }).error.trim() !== ''
  ) {
    return new Error((data as { error: string }).error)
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
    throw new Error(response.error || fallbackMessage)
  }
  return response?.data ?? []
}

function unwrapObjectEnvelope<T>(response: ApiResponse<T> | T, fallbackMessage: string): T {
  if (typeof response === 'object' && response !== null && 'success' in response) {
    const envelope = response as ApiResponse<T>
    if (envelope.success === false) {
      throw new Error(envelope.error || fallbackMessage)
    }
    if (envelope.data === undefined) {
      throw new Error(fallbackMessage)
    }
    return envelope.data
  }
  return response as T
}

function toCooldownOutcome(data: CooldownPayload): TrialStartOutcome {
  return {
    kind: 'cooldown',
    remainingHours: typeof data.remainingHours === 'number' ? data.remainingHours : undefined,
    remainingMinutes: typeof data.remainingMinutes === 'number' ? data.remainingMinutes : undefined,
    remainingSeconds: typeof data.remainingSeconds === 'number' ? data.remainingSeconds : undefined,
    cooldownEndsAt: typeof data.cooldownEndsAt === 'string' ? data.cooldownEndsAt : undefined,
    message:
      typeof data.error === 'string' && data.error.trim() !== '' ? data.error : undefined,
  }
}

export function createHttpCaptivePortalTransport(
  api: CaptivePortalPublicApi = publicAPI
): CaptivePortalTransport {
  return {
    async getRouters() {
      try {
        const response = await api.getRouters()
        return unwrapListEnvelope(response, 'Failed to load routers')
      } catch (error) {
        throw extractError(error, 'Failed to load routers')
      }
    },

    async getPlans() {
      try {
        const response = await api.getPlans()
        return unwrapListEnvelope(response, 'Failed to load plans')
      } catch (error) {
        throw extractError(error, 'Failed to load plans')
      }
    },

    async getTrialStatus(macAddress: string): Promise<TrialStatus> {
      try {
        const response = await api.getTrialStatus(macAddress)
        return unwrapObjectEnvelope(response, 'Failed to check trial status')
      } catch (error) {
        throw extractError(error, 'Failed to check trial status')
      }
    },

    async startTrial(request: StartTrialRequest): Promise<TrialStartOutcome> {
      try {
        const response = await api.startTrial(request)
        if (
          typeof response === 'object' &&
          response !== null &&
          response.success === false &&
          (response as CooldownPayload).inCooldown === true
        ) {
          return toCooldownOutcome(response as CooldownPayload)
        }
        const data: StartTrialResponse = unwrapObjectEnvelope(response, 'Failed to activate trial')
        return {
          kind: 'started',
          session: data.session,
        }
      } catch (error) {
        const axiosResponse = getAxiosResponse(error)
        const data = axiosResponse?.data
        const isCooldownPayload =
          typeof data === 'object' &&
          data !== null &&
          (data as CooldownPayload).inCooldown === true
        if (axiosResponse?.status === 429 || isCooldownPayload) {
          return toCooldownOutcome(
            typeof data === 'object' && data !== null ? (data as CooldownPayload) : {}
          )
        }
        throw extractError(error, 'Failed to activate trial')
      }
    },

    async initiatePayment(request: PaymentRequest): Promise<PaymentInitiateOutcome> {
      try {
        const response = await api.makePayment(request)
        if (typeof response === 'object' && response !== null && response.success === false) {
          throw new Error(response.error || 'Payment initiation failed')
        }
        const raw = response as {
          data?: { reference?: unknown; authorization_url?: unknown }
          reference?: unknown
          authorization_url?: unknown
        }
        const reference =
          readNonEmptyString(raw.data?.reference) ?? readNonEmptyString(raw.reference)
        if (!reference) {
          throw new Error('No payment reference returned from server')
        }
        const authorizationUrl =
          readNonEmptyString(raw.data?.authorization_url) ??
          readNonEmptyString(raw.authorization_url)
        if (!authorizationUrl || authorizationUrl.startsWith(MOCK_BACHS_URL_PREFIX)) {
          return { kind: 'poll', reference }
        }
        return {
          kind: 'redirect',
          reference,
          authorizationUrl,
        }
      } catch (error) {
        throw extractError(error, 'Payment initiation failed')
      }
    },

    async getPaymentStatus(
      reference: string,
      contact?: { phone?: string; email?: string }
    ): Promise<NormalizedPaymentStatus> {
      try {
        const response = await api.getPaymentStatus(reference, contact)
        const data = unwrapObjectEnvelope(response, 'Unable to verify payment status')
        const rawStatus = typeof data?.status === 'string' ? data.status.trim().toUpperCase() : ''
        const status = PAYMENT_STATUS_MAP[rawStatus]
        if (!status) {
          throw new Error('Unable to verify payment status')
        }
        return {
          status,
          sessionToken: readNonEmptyString(data.sessionToken),
          plan: data.payment?.plan,
        }
      } catch (error) {
        throw extractError(error, 'Unable to verify payment status')
      }
    },

    async connect(sessionToken: string): Promise<ConnectResult> {
      try {
        const response = await api.connect({ sessionToken })
        const data = unwrapObjectEnvelope(response, 'Connection failed')
        const session =
          typeof data?.session === 'object' && data.session !== null
            ? (data.session as { plan?: unknown; endTime?: unknown })
            : undefined
        return {
          planName: typeof session?.plan === 'string' ? session.plan : undefined,
          endTime: typeof session?.endTime === 'string' ? session.endTime : undefined,
        }
      } catch (error) {
        throw extractError(error, 'Connection failed')
      }
    },
  }
}
