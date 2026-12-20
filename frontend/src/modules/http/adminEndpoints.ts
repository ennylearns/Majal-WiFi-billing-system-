import type {
  BillingCheckoutResult,
  DashboardStats,
  DeleteUnusedBatchVouchersResponse,
  DeleteVouchersResponse,
  GeneratedVoucherBatchResponse,
  GenerateVoucherBatchPayload,
  HealthCheckResponse,
  MacBinding,
  OnboardingStatus,
  OperatorBillingSummary,
  Payment,
  PaymentGatewaySettings,
  Plan,
  PlatformOperator,
  Router,
  Session,
  TestPaymentGatewayResult,
  UpdatePaymentGatewayPayload,
  User,
  VoucherBatch,
  VoucherListResponse,
} from "../../types";
import { readNonEmptyString } from "./httpError";
import type { HttpClient, PaginatedList } from "./types";

export interface TerminateUserSessionsResult {
  terminatedCount: number;
  message: string;
}

export interface ToggleUserActiveResult {
  isActive: boolean;
  user?: User;
  message: string;
}

export interface ActionMessageResult {
  message: string;
}

export type CreatePlanPayload = Omit<
  Plan,
  "id" | "createdAt" | "updatedAt" | "isActive"
>;

export interface AdminEndpoints {
  getDashboardStats(): Promise<DashboardStats>;
  getUsers(params?: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<PaginatedList<User>>;
  getUserSessions(userId: string): Promise<Session[]>;
  terminateUserSessions(userId: string): Promise<TerminateUserSessionsResult>;
  toggleUserActive(userId: string): Promise<ToggleUserActiveResult>;
  getUserMacBindings(userId: string): Promise<MacBinding[]>;
  getPlans(): Promise<Plan[]>;
  createPlan(data: CreatePlanPayload): Promise<Plan>;
  updatePlan(id: string, data: Partial<Plan>): Promise<Plan>;
  deletePlan(id: string): Promise<ActionMessageResult>;
  getSessions(params?: {
    page?: number;
    limit?: number;
    status?: string;
  }): Promise<PaginatedList<Session>>;
  getSessionById(id: string): Promise<Session>;
  terminateSession(id: string): Promise<ActionMessageResult>;
  getPayments(params?: {
    page?: number;
    limit?: number;
    status?: string;
  }): Promise<PaginatedList<Payment>>;
  getRouters(): Promise<Router[]>;
  getVouchers(params?: {
    status?: string;
    planId?: string;
    batchId?: string;
    search?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }): Promise<VoucherListResponse>;
  getVoucherBatches(): Promise<VoucherBatch[]>;
  generateVoucherBatch(
    payload: GenerateVoucherBatchPayload
  ): Promise<GeneratedVoucherBatchResponse>;
  deleteVoucher(id: string): Promise<DeleteVouchersResponse>;
  bulkDeleteVouchers(ids: string[]): Promise<DeleteVouchersResponse>;
  deleteUnusedBatchVouchers(
    batchId: string
  ): Promise<DeleteUnusedBatchVouchersResponse>;
  getHealth(): Promise<HealthCheckResponse>;
  getOnboardingStatus(): Promise<OnboardingStatus>;
  getPaymentGatewaySettings(): Promise<PaymentGatewaySettings>;
  updatePaymentGatewaySettings(
    payload: UpdatePaymentGatewayPayload
  ): Promise<PaymentGatewaySettings>;
  testPaymentGatewayConnection(
    payload?: Partial<UpdatePaymentGatewayPayload>
  ): Promise<TestPaymentGatewayResult>;
  getBillingSummary(): Promise<OperatorBillingSummary>;
  initiateBillingCheckout(): Promise<BillingCheckoutResult>;
  getPlatformOperators(): Promise<PlatformOperator[]>;
  toggleOperatorBillingExempt(
    operatorId: string,
    billingExempt: boolean
  ): Promise<PlatformOperator>;
  grantOperatorSubscriptionDays(
    operatorId: string,
    days: number
  ): Promise<PlatformOperator>;
  updateOperatorMaxRouters(
    operatorId: string,
    maxRouters: number
  ): Promise<PlatformOperator>;
  suspendOperator(operatorId: string): Promise<PlatformOperator>;
  unsuspendOperator(operatorId: string): Promise<PlatformOperator>;
}

interface ActionEnvelope {
  message?: unknown;
}

export function createAdminEndpoints(client: HttpClient): AdminEndpoints {
  return {
    getDashboardStats() {
      return client.requestObject<DashboardStats>({
        method: "GET",
        url: "/admin/dashboard",
        authenticated: true,
        fallbackMessage: "Failed to load dashboard stats",
      });
    },

    getUsers(params) {
      return client.requestPaginated<User>({
        method: "GET",
        url: "/admin/users",
        params,
        authenticated: true,
        fallbackMessage: "Failed to load users",
      });
    },

    getUserSessions(userId) {
      return client.requestList<Session>({
        method: "GET",
        url: `/admin/users/${encodeURIComponent(userId)}/sessions`,
        authenticated: true,
        fallbackMessage: "Failed to load session history",
      });
    },

    async terminateUserSessions(userId) {
      const response = await client.requestEnvelope<
        ActionEnvelope & { terminatedCount?: unknown }
      >({
        method: "POST",
        url: `/admin/users/${encodeURIComponent(userId)}/terminate-sessions`,
        authenticated: true,
        fallbackMessage: "Failed to terminate active sessions",
      });
      const terminatedCount =
        typeof response.terminatedCount === "number"
          ? response.terminatedCount
          : 0;
      const message =
        readNonEmptyString(response.message) ??
        `${terminatedCount} active session(s) terminated`;
      return { terminatedCount, message };
    },

    async toggleUserActive(userId) {
      const response = await client.requestEnvelope<
        ActionEnvelope & { isActive?: unknown; data?: User }
      >({
        method: "POST",
        url: `/admin/users/${encodeURIComponent(userId)}/toggle-active`,
        authenticated: true,
        fallbackMessage: "Failed to update user status",
      });
      const isActive =
        typeof response.isActive === "boolean"
          ? response.isActive
          : Boolean(response.data?.isActive);
      const message =
        readNonEmptyString(response.message) ??
        `User ${isActive ? "activated" : "deactivated"} successfully`;
      return {
        isActive,
        user: response.data,
        message,
      };
    },

    getUserMacBindings(userId) {
      return client.requestList<MacBinding>({
        method: "GET",
        url: `/admin/users/${encodeURIComponent(userId)}/mac-bindings`,
        authenticated: true,
        fallbackMessage: "Failed to load MAC bindings",
      });
    },

    getPlans() {
      return client.requestList<Plan>({
        method: "GET",
        url: "/admin/plans",
        authenticated: true,
        fallbackMessage: "Failed to load plans",
      });
    },

    createPlan(data) {
      return client.requestObject<Plan>({
        method: "POST",
        url: "/admin/plans",
        data,
        authenticated: true,
        fallbackMessage: "Failed to create plan",
      });
    },

    updatePlan(id, data) {
      return client.requestObject<Plan>({
        method: "PUT",
        url: `/admin/plans/${encodeURIComponent(id)}`,
        data,
        authenticated: true,
        fallbackMessage: "Failed to update plan",
      });
    },

    async deletePlan(id) {
      const response = await client.requestEnvelope<ActionEnvelope>({
        method: "DELETE",
        url: `/admin/plans/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: "Failed to delete plan",
      });
      const message =
        readNonEmptyString(response.message) ?? "Plan deleted successfully";
      return { message };
    },

    getSessions(params) {
      return client.requestPaginated<Session>({
        method: "GET",
        url: "/admin/sessions",
        params,
        authenticated: true,
        fallbackMessage: "Failed to load sessions",
      });
    },

    getSessionById(id) {
      return client.requestObject<Session>({
        method: "GET",
        url: `/admin/sessions/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: "Failed to load session details",
      });
    },

    async terminateSession(id) {
      const response = await client.requestEnvelope<ActionEnvelope>({
        method: "POST",
        url: `/admin/sessions/${encodeURIComponent(id)}/terminate`,
        authenticated: true,
        fallbackMessage: "Failed to disconnect session",
      });
      const message =
        readNonEmptyString(response.message) ??
        "Session terminated successfully";
      return { message };
    },

    getPayments(params) {
      return client.requestPaginated<Payment>({
        method: "GET",
        url: "/admin/payments",
        params,
        authenticated: true,
        fallbackMessage: "Failed to load payments",
      });
    },

    getRouters() {
      return client.requestList<Router>({
        method: "GET",
        url: "/admin/routers",
        authenticated: true,
        fallbackMessage: "Failed to load routers",
      });
    },

    getVouchers(params) {
      return client.requestObject<VoucherListResponse>({
        method: "GET",
        url: "/admin/vouchers",
        params,
        authenticated: true,
        fallbackMessage: "Failed to load vouchers",
      });
    },

    getVoucherBatches() {
      return client.requestList<VoucherBatch>({
        method: "GET",
        url: "/admin/vouchers/batches",
        authenticated: true,
        fallbackMessage: "Failed to load voucher batches",
      });
    },

    generateVoucherBatch(payload) {
      return client.requestObject<GeneratedVoucherBatchResponse>({
        method: "POST",
        url: "/admin/vouchers/batches",
        data: payload,
        authenticated: true,
        fallbackMessage: "Failed to generate voucher batch",
      });
    },

    deleteVoucher(id) {
      return client.requestObject<DeleteVouchersResponse>({
        method: "DELETE",
        url: `/admin/vouchers/${encodeURIComponent(id)}`,
        authenticated: true,
        fallbackMessage: "Failed to delete voucher",
      });
    },

    bulkDeleteVouchers(ids) {
      return client.requestObject<DeleteVouchersResponse>({
        method: "POST",
        url: "/admin/vouchers/bulk-delete",
        data: { ids },
        authenticated: true,
        fallbackMessage: "Failed to delete selected vouchers",
      });
    },

    deleteUnusedBatchVouchers(batchId) {
      return client.requestObject<DeleteUnusedBatchVouchersResponse>({
        method: "DELETE",
        url: `/admin/vouchers/batches/${encodeURIComponent(batchId)}/unused`,
        authenticated: true,
        fallbackMessage: "Failed to delete unused batch vouchers",
      });
    },

    getHealth() {
      return client.requestRaw<HealthCheckResponse>({
        method: "GET",
        url: "/admin/health",
        authenticated: true,
        fallbackMessage: "Failed to fetch system health",
      });
    },

    getOnboardingStatus() {
      return client.requestObject<OnboardingStatus>({
        method: "GET",
        url: "/admin/onboarding",
        authenticated: true,
        fallbackMessage: "Failed to load onboarding status",
      });
    },

    getPaymentGatewaySettings() {
      return client.requestObject<PaymentGatewaySettings>({
        method: "GET",
        url: "/admin/settings/payment-gateway",
        authenticated: true,
        fallbackMessage: "Failed to load payment gateway settings",
      });
    },

    updatePaymentGatewaySettings(payload) {
      return client.requestObject<PaymentGatewaySettings>({
        method: "PUT",
        url: "/admin/settings/payment-gateway",
        data: payload,
        authenticated: true,
        fallbackMessage: "Failed to save payment gateway settings",
      });
    },

    testPaymentGatewayConnection(payload) {
      return client.requestObject<TestPaymentGatewayResult>({
        method: "POST",
        url: "/admin/settings/payment-gateway/test",
        data: payload ?? {},
        authenticated: true,
        fallbackMessage: "Gateway connection test failed",
      });
    },

    getBillingSummary() {
      return client.requestObject<OperatorBillingSummary>({
        method: "GET",
        url: "/admin/billing",
        authenticated: true,
        fallbackMessage: "Failed to load billing summary",
      });
    },

    initiateBillingCheckout() {
      return client.requestObject<BillingCheckoutResult>({
        method: "POST",
        url: "/admin/billing/checkout",
        authenticated: true,
        fallbackMessage: "Failed to initiate subscription checkout",
      });
    },

    getPlatformOperators() {
      return client.requestList<PlatformOperator>({
        method: "GET",
        url: "/platform/operators",
        authenticated: true,
        fallbackMessage: "Failed to load platform operators",
      });
    },

    toggleOperatorBillingExempt(operatorId, billingExempt) {
      return client.requestObject<PlatformOperator>({
        method: "PATCH",
        url: `/platform/operators/${encodeURIComponent(operatorId)}/billing-exempt`,
        data: { billingExempt },
        authenticated: true,
        fallbackMessage: "Failed to update billing exemption",
      });
    },

    grantOperatorSubscriptionDays(operatorId, days) {
      return client.requestObject<PlatformOperator>({
        method: "POST",
        url: `/platform/operators/${encodeURIComponent(operatorId)}/grant-days`,
        data: { days },
        authenticated: true,
        fallbackMessage: "Failed to grant subscription days",
      });
    },

    updateOperatorMaxRouters(operatorId, maxRouters) {
      return client.requestObject<PlatformOperator>({
        method: "PATCH",
        url: `/platform/operators/${encodeURIComponent(operatorId)}/max-routers`,
        data: { maxRouters },
        authenticated: true,
        fallbackMessage: "Failed to update router cap",
      });
    },

    suspendOperator(operatorId) {
      return client.requestObject<PlatformOperator>({
        method: "POST",
        url: `/platform/operators/${encodeURIComponent(operatorId)}/suspend`,
        authenticated: true,
        fallbackMessage: "Failed to suspend operator",
      });
    },

    unsuspendOperator(operatorId) {
      return client.requestObject<PlatformOperator>({
        method: "POST",
        url: `/platform/operators/${encodeURIComponent(operatorId)}/unsuspend`,
        authenticated: true,
        fallbackMessage: "Failed to unsuspend operator",
      });
    },
  };
}
