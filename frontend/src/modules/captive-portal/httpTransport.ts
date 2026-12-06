import { extractErrorMessage, httpClient, HttpError, isHttpError } from '../http'
import type { HttpClient } from '../http'
import type {
  Payment,
  PaymentRequest,
  PaymentStatusResponse,
  Plan,
  PublicRouter,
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

const MOCK_BACHS_URL_PREFIX = 'https://checkout.bachs.io/mock/'

const PAYMENT_STATUS_MAP: Record<string, Payment['status']> = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
}

type CooldownPayload = {
  error?: unknown
  message?: unknown
  inCooldown?: unknown
  remainingHours?: unknown
  remainingMinutes?: unknown
  remainingSeconds?: unknown
  cooldownEndsAt?: unknown
}

type RawPaymentInitiateResponse = {
  success?: boolean
  error?: unknown
  errors?: unknown
  message?: unknown
  data?: { reference?: unknown; authorization_url?: unknown }
  reference?: unknown
  authorization_url?: unknown
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function toCooldownOutcome(data: CooldownPayload): TrialStartOutcome {
  return {
    kind: 'cooldown',
    remainingHours: typeof data.remainingHours === 'number' ? data.remainingHours : undefined,
    remainingMinutes: typeof data.remainingMinutes === 'number' ? data.remainingMinutes : undefined,
    remainingSeconds: typeof data.remainingSeconds === 'number' ? data.remainingSeconds : undefined,
    cooldownEndsAt: typeof data.cooldownEndsAt === 'string' ? data.cooldownEndsAt : undefined,
    message: readNonEmptyString(data.error) ?? readNonEmptyString(data.message),
  }
}

export function createHttpCaptivePortalTransport(
  client: HttpClient = httpClient
): CaptivePortalTransport {
  return {
    getRouters() {
      return client.requestList<PublicRouter>({
        method: 'GET',
        url: '/public/routers',
        authenticated: false,
        fallbackMessage: 'Failed to load routers',
      })
    },

    getPlans() {
      return client.requestList<Plan>({
        method: 'GET',
        url: '/public/plans',
        authenticated: false,
        fallbackMessage: 'Failed to load plans',
      })
    },

    getTrialStatus(macAddress: string): Promise<TrialStatus> {
      return client.requestObject<TrialStatus>({
        method: 'GET',
        url: '/public/trial/status',
        params: { macAddress },
        authenticated: false,
        fallbackMessage: 'Failed to check trial status',
      })
    },

    async startTrial(request: StartTrialRequest): Promise<TrialStartOutcome> {
      try {
        const data = await client.requestObject<StartTrialResponse>({
          method: 'POST',
          url: '/public/trial/start',
          data: request,
          authenticated: false,
          fallbackMessage: 'Failed to activate trial',
        })
        return {
          kind: 'started',
          session: data.session,
        }
      } catch (error) {
        if (isHttpError(error)) {
          const payload = isRecord(error.payload) ? (error.payload as CooldownPayload) : undefined
          if (error.status === 429 || payload?.inCooldown === true) {
            return toCooldownOutcome(payload ?? {})
          }
        }
        throw error
      }
    },

    async initiatePayment(request: PaymentRequest): Promise<PaymentInitiateOutcome> {
      const raw = await client.requestRaw<RawPaymentInitiateResponse>({
        method: 'POST',
        url: '/public/payment',
        data: request,
        authenticated: false,
        fallbackMessage: 'Payment initiation failed',
      })
      if (isRecord(raw) && raw.success === false) {
        throw new HttpError({
          status: 200,
          message: extractErrorMessage({
            data: raw,
            fallbackMessage: 'Payment initiation failed',
          }),
          payload: raw,
        })
      }
      const reference =
        readNonEmptyString(raw?.data?.reference) ?? readNonEmptyString(raw?.reference)
      if (!reference) {
        throw new Error('No payment reference returned from server')
      }
      const authorizationUrl =
        readNonEmptyString(raw?.data?.authorization_url) ??
        readNonEmptyString(raw?.authorization_url)
      if (!authorizationUrl || authorizationUrl.startsWith(MOCK_BACHS_URL_PREFIX)) {
        return { kind: 'poll', reference }
      }
      return {
        kind: 'redirect',
        reference,
        authorizationUrl,
      }
    },

    async getPaymentStatus(
      reference: string,
      contact?: { phone?: string; email?: string }
    ): Promise<NormalizedPaymentStatus> {
      const data = await client.requestObject<PaymentStatusResponse>({
        method: 'GET',
        url: `/public/payment/status/${encodeURIComponent(reference)}`,
        params: contact,
        authenticated: false,
        fallbackMessage: 'Unable to verify payment status',
      })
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
    },

    async connect(sessionToken: string): Promise<ConnectResult> {
      const data = await client.requestObject<{ session?: { plan?: unknown; endTime?: unknown } }>({
        method: 'POST',
        url: '/public/connect',
        data: { sessionToken },
        authenticated: false,
        fallbackMessage: 'Connection failed',
      })
      const session = isRecord(data?.session) ? data.session : undefined
      return {
        planName: typeof session?.plan === 'string' ? session.plan : undefined,
        endTime: typeof session?.endTime === 'string' ? session.endTime : undefined,
      }
    },
  }
}
