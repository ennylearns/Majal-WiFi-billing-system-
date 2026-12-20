import { isHttpError, isRecord, readNonEmptyString } from '../http'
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
  ConnectContext,
  ConnectResult,
  NormalizedPaymentStatus,
  PaymentInitiateOutcome,
  PortalBootstrapResult,
  RedeemVoucherRequest,
  RedeemVoucherResult,
  ResumeSessionRequest,
  ResumeSessionResult,
  TrialStartOutcome,
} from './types'

const MOCK_BACHS_URL_PREFIX = 'https://checkout.bachs.io/mock/'
const MOCK_PAYSTACK_URL_PREFIX = 'https://checkout.paystack.com/mock/'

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
  data?: { reference?: unknown; authorization_url?: unknown }
  reference?: unknown
  authorization_url?: unknown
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
  client: HttpClient
): CaptivePortalTransport {
  return {
    getPortalBootstrap(params: { slug?: string; routerId?: string }) {
      if (params.slug) {
        return client.requestObject<PortalBootstrapResult>({
          method: 'GET',
          url: `/public/portal/${encodeURIComponent(params.slug)}`,
          authenticated: false,
          fallbackMessage: 'Failed to load portal',
        })
      }
      return client.requestObject<PortalBootstrapResult>({
        method: 'GET',
        url: '/public/portal',
        params: params.routerId ? { routerId: params.routerId } : undefined,
        authenticated: false,
        fallbackMessage: 'Failed to load portal',
      })
    },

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

    getTrialStatus(macAddress: string, routerId?: string): Promise<TrialStatus> {
      return client.requestObject<TrialStatus>({
        method: 'GET',
        url: '/public/trial/status',
        params: routerId ? { macAddress, routerId } : { macAddress },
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
      const raw = await client.requestEnvelope<RawPaymentInitiateResponse>({
        method: 'POST',
        url: '/public/payment',
        data: request,
        authenticated: false,
        fallbackMessage: 'Payment initiation failed',
      })
      const reference =
        readNonEmptyString(raw?.data?.reference) ?? readNonEmptyString(raw?.reference)
      if (!reference) {
        throw new Error('No payment reference returned from server')
      }
      const authorizationUrl =
        readNonEmptyString(raw?.data?.authorization_url) ??
        readNonEmptyString(raw?.authorization_url)
      if (
        !authorizationUrl ||
        authorizationUrl.startsWith(MOCK_BACHS_URL_PREFIX) ||
        authorizationUrl.startsWith(MOCK_PAYSTACK_URL_PREFIX)
      ) {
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

    async connect(sessionToken: string, context?: ConnectContext): Promise<ConnectResult> {
      const data = await client.requestObject<{ session?: { plan?: unknown; endTime?: unknown } }>({
        method: 'POST',
        url: '/public/connect',
        data: {
          sessionToken,
          ...(context?.ipAddress ? { ipAddress: context.ipAddress } : {}),
          ...(context?.macAddress ? { macAddress: context.macAddress } : {}),
        },
        authenticated: false,
        fallbackMessage: 'Connection failed',
      })
      const session = isRecord(data?.session) ? data.session : undefined
      return {
        planName: typeof session?.plan === 'string' ? session.plan : undefined,
        endTime: typeof session?.endTime === 'string' ? session.endTime : undefined,
      }
    },

    async resumeSession(request: ResumeSessionRequest): Promise<ResumeSessionResult> {
      const data = await client.requestObject<{
        active?: unknown
        session?: {
          id?: unknown
          kind?: unknown
          planName?: unknown
          startTime?: unknown
          endTime?: unknown
          routerId?: unknown
        }
      }>({
        method: 'POST',
        url: '/public/session/resume',
        data: {
          macAddress: request.macAddress,
          routerId: request.routerId,
          ...(request.ipAddress ? { ipAddress: request.ipAddress } : {}),
        },
        authenticated: false,
        fallbackMessage: 'Failed to resume session',
      })

      if (data?.active !== true || !isRecord(data.session)) {
        return { active: false }
      }

      const id = readNonEmptyString(data.session.id)
      const kind =
        data.session.kind === 'trial'
          ? 'trial'
          : data.session.kind === 'paid'
            ? 'paid'
            : undefined
      const planName = readNonEmptyString(data.session.planName)
      const startTime = readNonEmptyString(data.session.startTime)
      const endTime = readNonEmptyString(data.session.endTime)
      const routerId = readNonEmptyString(data.session.routerId) ?? request.routerId

      if (!id || !kind || !planName || !startTime || !endTime) {
        return { active: false }
      }

      return {
        active: true,
        session: { id, kind, planName, startTime, endTime, routerId },
      }
    },

    redeemVoucher(request: RedeemVoucherRequest): Promise<RedeemVoucherResult> {
      return client.requestObject<RedeemVoucherResult>({
        method: 'POST',
        url: '/public/vouchers/redeem',
        data: {
          code: request.code,
          routerId: request.routerId,
          ...(request.macAddress ? { macAddress: request.macAddress } : {}),
          ...(request.ipAddress ? { ipAddress: request.ipAddress } : {}),
          ...(request.slug ? { slug: request.slug } : {}),
        },
        authenticated: false,
        fallbackMessage: 'Failed to redeem voucher',
      })
    },
  }
}
