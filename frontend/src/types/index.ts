export type SubscriptionStatus =
  "EXEMPT" | "TRIAL" | "ACTIVE" | "GRACE" | "SOFT_LOCKED" | "SUSPENDED";

export interface User {
  id: string;
  operatorId?: string | null;
  operatorName?: string | null;
  email?: string;
  phone: string;
  role:
    | "CUSTOMER"
    | "OPERATOR"
    | "PLATFORM_ADMIN"
    | "ADMIN"
    | "SUPER_ADMIN"
    | "TECHNICIAN"
    | "SUPPORT";
  subscriptionStatus?: SubscriptionStatus;
  isActive: boolean;
  createdAt: string;
}

export interface Plan {
  id: string;
  name: string;
  description?: string;
  price: number;
  duration: number;
  dataLimit: string;
  speedLimit: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  routerId?: string;
  router?: {
    id: string;
    name: string;
    location: string;
  };
}

export interface PublicRouter {
  id: string;
  name: string;
  location: string;
}

export interface Session {
  id: string;
  userId: string | null;
  planId: string;
  macAddress?: string;
  ipAddress?: string;
  phone?: string;
  email?: string;
  startTime: string;
  endTime?: string;
  status: "ACTIVE" | "EXPIRED" | "TERMINATED";
  sessionToken: string;
  isTrial?: boolean;
  wasTrial?: boolean;
  user?: User;
  plan?: Plan;
}

export interface Payment {
  id: string;
  userId: string;
  planId: string;
  amount: number;
  paymentReference?: string;
  checkoutRequestId?: string;
  status: "PENDING" | "COMPLETED" | "FAILED" | "CANCELLED";
  paymentMethod: string;
  createdAt: string;
  updatedAt: string;
  user?: User;
  plan?: Plan;
}

export interface DashboardStats {
  totalUsers: number;
  activeUsers: number;
  totalRevenue: number;
  todayRevenue: number;
  activeSessions: number;
  totalSessions: number;
}

export interface HealthServiceStatus {
  status: "ok" | "error";
  message?: string;
}

export interface HealthCheckResponse {
  postgres: HealthServiceStatus;
  bachs: HealthServiceStatus;
  wireguard: HealthServiceStatus;
}

export interface OnboardingStatus {
  gatewayConfigured: boolean;
  routerProvisioned: boolean;
  planCreated: boolean;
  completed: boolean;
  operatorSlug?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  errors?: Array<{ msg: string; param: string }>;
  totals?: {
    revenue: number;
    count: number;
    pending: number;
    failed: number;
  };
}

export interface PaymentRequest {
  phone?: string;
  email?: string;
  planId: string;
  amount: number;
  macAddress?: string;
}

export interface PaymentStatusResponse {
  status: "pending" | "completed" | "failed" | "timeout" | "cancelled";
  sessionToken?: string;
  amount?: number;
  payment?: Payment;
}

export type RouterProvisioningStatus =
  "online" | "pending" | "unconfigured" | "offline" | "inactive";

export interface Router {
  id: string;
  name: string;
  location: string;
  host: string;
  port: number;
  username: string;
  password?: string;
  isActive: boolean;
  tunnelConnected?: boolean;
  lastHandshakeAt?: string | null;
  provisioningStatus?: RouterProvisioningStatus;
  hotspotPorts?: string[];
  antiShare?: boolean;
  configuredAt?: string | null;
  portalUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RouterInterface {
  name: string;
  type: string;
  running: boolean;
  isWan: boolean;
  currentBridge: string | null;
}

export interface ConfigureHotspotPayload {
  ports: string[];
  antiShare: boolean;
}

export type RouterReadinessStatus =
  "online" | "unconfigured" | "tunnel_offline" | "auth_failed" | "unreachable";

export interface ReadinessCheckItem {
  passed: boolean;
  detail: string;
}

export interface ReadinessApiCheckItem extends ReadinessCheckItem {
  boardModel: string | null;
  routerOsVersion: string | null;
}

export interface RouterReadinessChecks {
  tunnel: ReadinessCheckItem;
  api: ReadinessApiCheckItem;
  hotspot: ReadinessCheckItem;
  redirect: ReadinessCheckItem;
  loginPage: ReadinessCheckItem;
}

export interface RouterReadinessResponse {
  success: boolean;
  ready?: boolean;
  status?: RouterReadinessStatus;
  boardModel?: string | null;
  routerOsVersion?: string | null;
  checks?: RouterReadinessChecks;
  portalUrl?: string;
  message?: string;
  error?: string;
}

export interface ProvisionScriptResponse {
  success: boolean;
  script?: string;
  oneLiner?: string;
  data?: {
    script: string;
    oneLiner?: string;
  };
  error?: string;
}

export interface CreateRouterData {
  name: string;
  location: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  isActive?: boolean;
}

export interface PortalBranding {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  supportPhone: string | null;
  freeTrialEnabled: boolean;
  freeTrialDurationMinutes: number;
  subscriptionStatus?: SubscriptionStatus;
  serviceUnavailable?: boolean;
}

export interface TrialStatus {
  status: "ACTIVE" | "COOLDOWN" | "ELIGIBLE" | "DISABLED";
  isEligible: boolean;
  inCooldown: boolean;
  freeTrialEnabled?: boolean;
  durationMinutes?: number;
  remainingSeconds?: number;
  remainingHours?: number;
  remainingMinutes?: number;
  cooldownEndsAt?: string;
  session?: {
    id: string;
    sessionToken?: string;
    startTime: string;
    endTime: string;
    routerId?: string;
  };
}

export interface StartTrialRequest {
  routerId: string;
  macAddress: string;
  ipAddress?: string;
}

export interface StartTrialResponse {
  message: string;
  session: {
    id: string;
    sessionToken: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
  };
}

export interface MacBinding {
  macAddress: string;
  lastSeen?: string;
  ipAddress?: string | null;
  routerId?: string | null;
}

export type PaymentProvider = "PAYSTACK" | "BACHS";

export interface MaskedSecret {
  isConfigured: boolean;
  last4: string | null;
  masked: string | null;
}

export interface PaymentGatewaySettings {
  operatorId: string;
  provider: PaymentProvider | null;
  isConfigured: boolean;
  paystack: {
    publicKey: string | null;
    secretKey: MaskedSecret;
  };
  bachs: {
    apiKey: MaskedSecret;
    webhookSecret: MaskedSecret;
  };
  webhookUrls: {
    paystack: string;
    bachs: string;
  };
}

export interface UpdatePaymentGatewayPayload {
  provider: PaymentProvider;
  paystack?: {
    publicKey?: string;
    secretKey?: string;
  };
  bachs?: {
    apiKey?: string;
    webhookSecret?: string;
  };
}

export interface TestPaymentGatewayResult {
  ok: boolean;
  message?: string;
}

export interface SubscriptionPaymentRecord {
  id: string;
  operatorId: string;
  amount: number;
  status: string;
  providerReference?: string | null;
  checkoutUrl?: string | null;
  periodDays: number;
  paidAt?: string | null;
  createdAt: string;
}

export interface OperatorBillingSummary {
  operatorId: string;
  status: SubscriptionStatus;
  billingExempt: boolean;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  subscriptionExpiresAt: string | null;
  graceEndsAt: string | null;
  routerCount: number;
  maxRouters: number;
  priceNgn: number;
  periodDays: number;
  payments: SubscriptionPaymentRecord[];
}

export interface BillingCheckoutResult {
  subscriptionPaymentId: string;
  reference: string;
  accessCode?: string;
  authorizationUrl: string | null;
  amount: number;
  periodDays: number;
}

export interface PlatformOperator {
  id: string;
  name: string;
  slug: string;
  billingExempt: boolean;
  maxRouters: number;
  routerCount: number;
  subscriptionStatus: SubscriptionStatus;
  rawSubscriptionStatus: string;
  trialEndsAt: string | null;
  subscriptionExpiresAt: string | null;
  graceEndsAt: string | null;
  expiryDate: string | null;
  totalPaymentVolume: number;
  createdAt: string;
  updatedAt: string;
}

export type VoucherStoredStatus = "UNUSED" | "REDEEMED";
export type VoucherEffectiveStatus = "UNUSED" | "REDEEMED" | "EXPIRED";

export interface VoucherPlanSummary {
  id: string;
  name: string;
  price: number;
  duration: number;
  dataLimit: string;
  speedLimit: string;
}

export interface VoucherRouterSummary {
  id: string;
  name: string;
  location: string;
}

export interface Voucher {
  id: string;
  operatorId: string;
  batchId: string;
  planId: string;
  routerId: string;
  code: string;
  status: VoucherStoredStatus;
  effectiveStatus: VoucherEffectiveStatus;
  expiresAt: string | null;
  redeemedAt: string | null;
  sessionId: string | null;
  createdAt: string;
  plan?: VoucherPlanSummary;
  router?: VoucherRouterSummary;
}

export interface VoucherBatch {
  id: string;
  operatorId: string;
  planId: string;
  routerId: string;
  quantity: number;
  expiresAt: string | null;
  createdAt: string;
  plan?: VoucherPlanSummary;
  router?: VoucherRouterSummary;
  totalCount: number;
  unusedCount: number;
  redeemedCount: number;
  expiredCount: number;
}

export interface VoucherSummaryKPIs {
  totalGenerated: number;
  totalBatches: number;
  unusedCount: number;
  unusedValue: number;
  redeemedCount: number;
  redeemedPercentage: number;
  soldValue: number;
}

export interface VoucherStockByPlanItem {
  planId: string;
  planName: string;
  planPrice: number;
  total: number;
  unused: number;
  redeemed: number;
  expired: number;
}

export interface VoucherListResponse {
  vouchers: Voucher[];
  summary: VoucherSummaryKPIs;
  stockByPlan: VoucherStockByPlanItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface DeleteVouchersResponse {
  deletedCount: number;
  deletedBatchIds: string[];
}

export interface DeleteUnusedBatchVouchersResponse {
  deletedCount: number;
  remainingCount: number;
  batchDeleted: boolean;
}

export interface GenerateVoucherBatchPayload {
  planId: string;
  routerId?: string | null;
  quantity: number;
  expiresAt?: string | null;
}

export interface GeneratedVoucherBatchResponse {
  batch: {
    id: string;
    operatorId: string;
    planId: string;
    routerId: string;
    quantity: number;
    expiresAt: string | null;
    createdAt: string;
    plan: VoucherPlanSummary;
    router: VoucherRouterSummary;
  };
  vouchers: Voucher[];
}
