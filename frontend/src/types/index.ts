export interface User {
  id: string
  email?: string
  phone: string
  firstName?: string
  lastName?: string
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN' | 'TECHNICIAN' | 'SUPPORT'
  isActive: boolean
  createdAt: string
}

export interface Plan {
  id: string
  name: string
  description?: string
  price: number
  duration: number
  dataLimit: string
  speedLimit: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  routerId?: string
  router?: {
    id: string
    name: string
    location: string
  }
}

export interface PublicRouter {
  id: string
  name: string
  location: string
}

export interface Session {
  id: string
  userId: string
  planId: string
  macAddress?: string
  ipAddress?: string
  phone?: string
  email?: string
  startTime: string
  endTime?: string
  status: 'ACTIVE' | 'EXPIRED' | 'TERMINATED'
  dataUsed: number
  sessionToken: string
  routerSessionId?: string
  isTrial?: boolean
  wasTrial?: boolean
  user?: User
  plan?: Plan
}

export interface Payment {
  id: string
  userId: string
  planId: string
  amount: number
  paymentReference?: string
  checkoutRequestId?: string
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
  paymentMethod: string
  createdAt: string
  updatedAt: string
  user?: User
  plan?: Plan
}

export interface DashboardStats {
  totalUsers: number
  activeUsers: number
  totalRevenue: number
  todayRevenue: number
  activeSessions: number
  totalSessions: number
}

export interface HealthServiceStatus {
  status: 'ok' | 'error'
  message?: string
}

export interface HealthCheckResponse {
  postgres: HealthServiceStatus
  bachs: HealthServiceStatus
  wireguard: HealthServiceStatus
}

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  errors?: Array<{ msg: string; param: string }>
  totals?: {
    revenue: number
    count: number
    pending: number
    failed: number
  }
}

export interface PaginatedResponse<T> {
  data?: T[]
  payments?: T[]
  sessions?: T[]
  users?: T[]
  pagination: {
    page: number
    limit: number
    total: number
    pages: number
  }
  totals?: {
    revenue: number
    count: number
    pending: number
    failed: number
  }
}

export interface PaymentRequest {
  phone?: string
  email?: string
  planId: string
  amount: number
  macAddress?: string
}

export interface PaymentInitiateData {
  reference: string
  access_code: string
  authorization_url?: string
}

export interface PaymentStatusResponse {
  status: 'pending' | 'completed' | 'failed' | 'timeout' | 'cancelled'
  sessionToken?: string
  amount?: number
  payment?: Payment
}

export interface ConnectionRequest {
  sessionToken: string
}

export type RouterProvisioningStatus = 'online' | 'pending' | 'unconfigured' | 'offline' | 'inactive'

export interface Router {
  id: string
  name: string
  location: string
  host: string
  port: number
  username: string
  password?: string
  isActive: boolean
  tunnelConnected?: boolean
  lastHandshakeAt?: string | null
  provisioningStatus?: RouterProvisioningStatus
  hotspotPorts?: string[]
  antiShare?: boolean
  configuredAt?: string | null
  portalUrl?: string
  createdAt: string
  updatedAt: string
}

export interface RouterInterface {
  name: string
  type: string
  running: boolean
  isWan: boolean
  currentBridge: string | null
}

export interface ConfigureHotspotPayload {
  ports: string[]
  antiShare: boolean
}

export type RouterReadinessStatus =
  | 'online'
  | 'unconfigured'
  | 'tunnel_offline'
  | 'auth_failed'
  | 'unreachable'

export interface ReadinessCheckItem {
  passed: boolean
  detail: string
}

export interface ReadinessApiCheckItem extends ReadinessCheckItem {
  boardModel: string | null
  routerOsVersion: string | null
}

export interface RouterReadinessChecks {
  tunnel: ReadinessCheckItem
  api: ReadinessApiCheckItem
  hotspot: ReadinessCheckItem
  redirect: ReadinessCheckItem
  loginPage: ReadinessCheckItem
}

export interface RouterReadinessResponse {
  success: boolean
  ready?: boolean
  status?: RouterReadinessStatus
  boardModel?: string | null
  routerOsVersion?: string | null
  checks?: RouterReadinessChecks
  portalUrl?: string
  message?: string
  error?: string
}

export type TestConnectionResponse = RouterReadinessResponse

export interface ProvisionScriptResponse {
  success: boolean
  script?: string
  oneLiner?: string
  data?: {
    script: string
    oneLiner?: string
  }
  error?: string
}

export interface CreateRouterData {
  name: string
  location: string
  host?: string
  port?: number
  username?: string
  password?: string
  isActive?: boolean
}

export interface TrialStatus {
  status: 'ACTIVE' | 'COOLDOWN' | 'ELIGIBLE'
  isEligible: boolean
  inCooldown: boolean
  remainingSeconds?: number
  remainingHours?: number
  remainingMinutes?: number
  cooldownEndsAt?: string
  session?: {
    id: string
    sessionToken: string
    startTime: string
    endTime: string
    routerId?: string
  }
}

export interface StartTrialRequest {
  routerId: string
  macAddress: string
  ipAddress?: string
}

export interface StartTrialResponse {
  message: string
  session: {
    id: string
    sessionToken: string
    startTime: string
    endTime: string
    durationMinutes: number
  }
}

export interface MacBinding {
  macAddress: string
  lastSeen?: string
  ipAddress?: string | null
  routerId?: string | null
}
