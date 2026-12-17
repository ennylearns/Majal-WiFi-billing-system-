import type {
  Payment,
  PaymentRequest,
  Plan,
  PortalBranding,
  PublicRouter,
  StartTrialRequest,
  StartTrialResponse,
  TrialStatus,
} from '../../types'

export type ActiveSession = {
  kind: 'trial' | 'paid'
  status: 'ACTIVE'
  planName: string
  endTime: string
}

export type CheckoutState =
  | { phase: 'idle' }
  | { phase: 'initiating'; plan: Plan }
  | { phase: 'redirecting'; plan: Plan; reference: string }
  | { phase: 'verifying'; reference: string; plan?: Plan }
  | { phase: 'completed'; plan?: Plan }
  | { phase: 'failed'; message?: string }
  | { phase: 'cancelled' }
  | { phase: 'timeout' }

export type TrialCountdownState = {
  display: string
  remainingSeconds: number
  isExpired: boolean
  isWarning: boolean
}

export type GuestContactState = {
  isOpen: boolean
  phone: string
  email: string
  errors: {
    phone?: string
    email?: string
  }
  pendingPlan: Plan | null
}

export type CaptivePortalQuery = {
  slug?: string | null
  routerId?: string | null
  router?: string | null
  mac?: string | null
  macAddress?: string | null
  ip?: string | null
  ipAddress?: string | null
  phone?: string | null
  email?: string | null
  checkoutId?: string | null
  paymentCancelled?: string | null
  cancelled?: string | null
}

export type PortalNotice = {
  level: 'success' | 'error'
  message: string
}

export type TrialStartOutcome =
  | {
      kind: 'started'
      session: StartTrialResponse['session']
    }
  | {
      kind: 'cooldown'
      remainingHours?: number
      remainingMinutes?: number
      remainingSeconds?: number
      cooldownEndsAt?: string
      message?: string
    }

export type PaymentInitiateOutcome =
  | {
      kind: 'redirect'
      reference: string
      authorizationUrl: string
    }
  | {
      kind: 'poll'
      reference: string
    }

export type NormalizedPaymentStatus = {
  status: Payment['status']
  sessionToken?: string
  plan?: Plan
}

export type ConnectResult = {
  planName?: string
  endTime?: string
}

export type ConnectContext = {
  ipAddress?: string
  macAddress?: string
}

export type PortalBootstrapResult = {
  operator: PortalBranding
  routers: PublicRouter[]
  plans: Plan[]
}

export type ResumeSessionRequest = {
  macAddress: string
  routerId: string
  ipAddress?: string
}

export type ResumedSession = {
  id: string
  kind: 'trial' | 'paid'
  planName: string
  startTime: string
  endTime: string
  routerId: string
}

export type ResumeSessionResult =
  | { active: false }
  | { active: true; session: ResumedSession }

export interface CaptivePortalTransport {
  getPortalBootstrap?(params: {
    slug?: string
    routerId?: string
  }): Promise<PortalBootstrapResult>
  getRouters(): Promise<PublicRouter[]>
  getPlans(): Promise<Plan[]>
  getTrialStatus(macAddress: string, routerId?: string): Promise<TrialStatus>
  startTrial(request: StartTrialRequest): Promise<TrialStartOutcome>
  initiatePayment(request: PaymentRequest): Promise<PaymentInitiateOutcome>
  getPaymentStatus(
    reference: string,
    contact?: { phone?: string; email?: string }
  ): Promise<NormalizedPaymentStatus>
  connect(sessionToken: string, context?: ConnectContext): Promise<ConnectResult>
  resumeSession?(request: ResumeSessionRequest): Promise<ResumeSessionResult>
}

export interface CaptivePortalNavigation {
  setRouterId(routerId: string): void
  redirectTo(url: string): void
}

export interface CaptivePortalClock {
  now(): number
  setTimeout(callback: () => void, ms: number): () => void
  setInterval(callback: () => void, ms: number): () => void
}

export type CaptivePortalNotifier = (notice: PortalNotice) => void

export type CaptivePortalSnapshot = {
  branding: PortalBranding | null
  portalNotFound: boolean
  routers: PublicRouter[]
  plans: Plan[]
  displayedPlans: Plan[]
  selectedRouter: PublicRouter | null
  selectedPlan: Plan | null
  isChangingLocation: boolean
  unrecognizedRouterParam: string | null
  loadingData: boolean
  session: ActiveSession | null
  checkout: CheckoutState
  trialStatus: TrialStatus | null
  trialCountdown: TrialCountdownState
  trialLoading: boolean
  trialExpiredBanner: boolean
  guestContact: GuestContactState
}

export interface CaptivePortalModule {
  getSnapshot(): CaptivePortalSnapshot
  subscribe(listener: () => void): () => void
  syncQuery(query: CaptivePortalQuery): Promise<void>
  selectRouter(routerId: string): void
  setChangingLocation(open: boolean): void
  selectPlan(plan: Plan | null): void
  pay(plan: Plan): Promise<void>
  setGuestContact(patch: { phone?: string; email?: string }): void
  submitGuestContact(): Promise<void>
  dismissGuestContact(): void
  startTrial(): Promise<void>
  dismissPayment(): void
  dispose(): void
}
