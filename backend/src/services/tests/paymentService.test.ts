import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PaymentService } from "../paymentService";
import { SessionService } from "../sessionService";
import { FakeHotspot } from "../hotspotClient";
import { createMockPrisma } from "../../test-utils/mockPrisma";
import {
  FakePaymentGateway,
  FakePaymentGatewayOptions,
} from "../../test-utils/fakePaymentGateway";

async function setup(
  options: {
    gateway?: FakePaymentGatewayOptions;
    planOverrides?: Record<string, any>;
  } = {}
) {
  const prisma = createMockPrisma();
  const hotspot = new FakeHotspot();
  const gateway = new FakePaymentGateway(options.gateway);
  const sessionService = new SessionService(prisma, () => hotspot);
  const gatewayResolver = {
    resolveForOperator: async () => ({ gateway, provider: "bachs" as const }),
    resolveForWebhook: async () => ({ gateway, provider: "bachs" as const }),
  };
  const service = new PaymentService(
    prisma,
    gateway,
    sessionService,
    gatewayResolver as any
  );

  const operator = await prisma.operator.create({
    data: {
      name: "Test Operator",
      slug: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    },
  });
  const router = await prisma.router.create({
    data: {
      operatorId: operator.id,
      name: "Test Router",
      location: "Zone 1",
      host: "192.168.88.10",
      port: 8728,
      username: "admin",
      password: "password123",
    },
  });
  const plan = await prisma.plan.create({
    data: {
      operatorId: operator.id,
      routerId: router.id,
      name: "Basic 1-Hour",
      description: "1 hour access",
      isActive: true,
      price: 100,
      duration: 1,
      dataLimit: "1GB",
      speedLimit: "10Mbps",
      ...options.planOverrides,
    },
  });

  return {
    prisma,
    hotspot,
    gateway,
    sessionService,
    service,
    operator,
    router,
    plan,
  };
}

describe("PaymentService.initiatePayment — successful initiation", () => {
  test("returns reference, access_code, and authorization_url from gateway", async () => {
    const { service, plan } = await setup({
      gateway: { referencePrefix: "test_ref_" },
    });
    const result = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+2348000000001",
    });

    assert.ok(result.reference.startsWith("test_ref_"));
    assert.ok(result.access_code);
    assert.ok(result.authorization_url?.startsWith("https://"));
  });

  test("creates a pending payment record with gateway reference", async () => {
    const { service, plan } = await setup({
      gateway: { defaultStatus: "pending" },
    });
    const result = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+2348000000002",
    });

    const status = await service.checkStatus(result.reference);
    assert.equal(status.status, "pending");
    assert.equal(status.amount, 100);
    assert.equal(status.payment.planId, plan.id);
    assert.equal(status.payment.checkoutRequestId, result.reference);
  });

  test("passes plan amount and email to the gateway", async () => {
    const { service, gateway, plan } = await setup();
    await service.initiatePayment({
      planId: plan.id,
      amount: 250,
      email: "buyer@example.com",
    });

    const last = gateway.getLastInitiatedPayment();
    assert.ok(last);
    assert.equal(last.amount, 250);
    assert.equal(last.email, "buyer@example.com");
    assert.equal(last.planId, plan.id);
  });
});

describe("PaymentService.initiatePayment — guest resolution & validation", () => {
  test("creates a new guest customer when phone is not in the database", async () => {
    const { service, operator, plan } = await setup();
    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+2349011111111",
    });

    const list = await service.listPayments({ operatorId: operator.id });
    assert.equal(list.payments.length, 1);
    assert.equal(list.payments[0].user.phone, "+2349011111111");
  });

  test("resolves existing customer by phone instead of creating a duplicate", async () => {
    const { prisma, service, operator, plan } = await setup();
    const existing = await prisma.user.create({
      data: {
        operatorId: operator.id,
        phone: "+2348077777777",
        role: "CUSTOMER",
      },
    });

    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+2348077777777",
    });

    const payments = await service.getUserPayments(existing.id);
    assert.equal(payments.length, 1);
  });

  test("resolves existing customer by email when phone is omitted", async () => {
    const { prisma, service, operator, plan } = await setup();
    const existing = await prisma.user.create({
      data: {
        operatorId: operator.id,
        phone: "+2348099999999",
        email: "known@example.com",
        role: "CUSTOMER",
      },
    });

    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      email: "known@example.com",
    });

    const payments = await service.getUserPayments(existing.id);
    assert.equal(payments.length, 1);
  });

  test("creates guest with email when neither phone nor email matches existing record", async () => {
    const { service, operator, plan } = await setup();
    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      email: "newguest@example.com",
    });

    const list = await service.listPayments({ operatorId: operator.id });
    assert.equal(list.payments.length, 1);
    assert.equal(list.payments[0].user.email, "newguest@example.com");
  });

  test("throws when neither phone nor email is provided", async () => {
    const { service, gateway, operator, plan } = await setup();
    await assert.rejects(
      () => service.initiatePayment({ planId: plan.id, amount: 100 }),
      { message: /at least one of phone or email/i }
    );

    assert.equal(gateway.initiatedPayments.length, 0);
    const list = await service.listPayments({ operatorId: operator.id });
    assert.equal(list.totals.count, 0);
  });

  test("throws when plan does not exist or is inactive without calling gateway", async () => {
    const { service, gateway, operator, plan } = await setup({
      planOverrides: { isActive: false },
    });
    await assert.rejects(
      () =>
        service.initiatePayment({
          planId: "nonexistent-plan-id",
          amount: 100,
          phone: "+2341",
        }),
      { message: /plan not found/i }
    );
    await assert.rejects(
      () =>
        service.initiatePayment({
          planId: plan.id,
          amount: 100,
          phone: "+2341",
        }),
      { message: /plan not found/i }
    );

    assert.equal(gateway.initiatedPayments.length, 0);
    const list = await service.listPayments({ operatorId: operator.id });
    assert.equal(list.totals.count, 0);
  });
});

describe("PaymentService.handleOperatorWebhook & fulfillPayment — settlement & session activation", () => {
  test("rejects invalid webhook signature and accepts valid signature", async () => {
    const { service, gateway, operator } = await setup({
      gateway: { secretKey: "webhook_test_secret" },
    });
    const payload = JSON.stringify({ event: "ignored.event", data: {} });

    await assert.rejects(
      () =>
        service.handleOperatorWebhook(
          operator.id,
          "bachs",
          payload,
          "invalid_signature_hex"
        ),
      { message: /invalid webhook signature/i }
    );

    const res = await service.handleOperatorWebhook(
      operator.id,
      "bachs",
      payload,
      gateway.createWebhookSignature(payload)
    );
    assert.deepEqual(res, { received: true });
  });

  test("transitions pending payment to completed and provisions active session via SessionService", async () => {
    const { service, sessionService, gateway, operator, plan } = await setup({
      gateway: { secretKey: "secret_fulfill" },
    });
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254799887766",
      email: "guest@example.com",
    });

    const payload = JSON.stringify({
      event: "collection.succeeded",
      data: {
        checkout_id: init.reference,
        customer: { phone: "+254799887766", email: "guest@example.com" },
      },
    });
    await service.handleOperatorWebhook(
      operator.id,
      "bachs",
      payload,
      gateway.createWebhookSignature(payload)
    );

    const status = await service.checkStatus(init.reference);
    assert.equal(status.status, "completed");
    assert.ok(status.sessionToken);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
    assert.equal(listed.sessions[0].sessionToken, status.sessionToken);
    assert.equal(listed.sessions[0].planId, plan.id);
    assert.equal(listed.sessions[0].phone, "+254799887766");
    assert.equal(listed.sessions[0].email, "guest@example.com");
  });

  test("fulfills payment using metadata paymentId when reference lookup falls back", async () => {
    const { prisma, service, sessionService, gateway, operator, plan } =
      await setup({
        gateway: { secretKey: "secret_fallback" },
      });
    const user = await prisma.user.create({
      data: {
        operatorId: operator.id,
        phone: "+254712345678",
        role: "CUSTOMER",
      },
    });
    const payment = await prisma.payment.create({
      data: {
        operatorId: operator.id,
        userId: user.id,
        planId: plan.id,
        amount: 150,
        status: "PENDING",
        checkoutRequestId: "internal_chk_123",
      },
    });

    const payload = JSON.stringify({
      event: "collection.succeeded",
      data: {
        checkout_id: "external_gateway_ref_999",
        metadata: { paymentId: payment.id },
      },
    });
    await service.handleOperatorWebhook(
      operator.id,
      "bachs",
      payload,
      gateway.createWebhookSignature(payload)
    );

    const status = await service.checkStatus("external_gateway_ref_999");
    assert.equal(status.status, "completed");
    assert.ok(status.sessionToken);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
    assert.equal(listed.sessions[0].sessionToken, status.sessionToken);
  });
});

describe("PaymentService.checkStatus — polling & gateway verification", () => {
  test("returns completed status and active session token when payment is already COMPLETED", async () => {
    const { service, gateway, operator, plan } = await setup({
      gateway: { secretKey: "poll_secret" },
    });
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254700000001",
    });
    const payload = JSON.stringify({
      event: "collection.succeeded",
      data: { checkout_id: init.reference },
    });
    await service.handleOperatorWebhook(
      operator.id,
      "bachs",
      payload,
      gateway.createWebhookSignature(payload)
    );

    const result = await service.checkStatus(init.reference);
    assert.equal(result.status, "completed");
    assert.ok(result.sessionToken);
  });

  test("triggers fulfillment when payment is PENDING and gateway confirms settlement", async () => {
    const { service, sessionService, gateway, operator, plan } = await setup();
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254700000002",
    });
    gateway.setTransactionStatus(init.reference, {
      status: "success",
      amount: 10000,
      reference: init.reference,
    });

    const result = await service.checkStatus(init.reference);
    assert.equal(result.status, "completed");
    assert.ok(result.sessionToken);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
    assert.equal(listed.sessions[0].sessionToken, result.sessionToken);
  });

  test("returns pending status when payment is PENDING and gateway verification is not successful", async () => {
    const { service, sessionService, gateway, operator, plan } = await setup();
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254700000003",
    });
    gateway.setTransactionStatus(init.reference, {
      status: "pending",
      amount: 10000,
    });

    const result = await service.checkStatus(init.reference);
    assert.equal(result.status, "pending");
    assert.equal(result.sessionToken, undefined);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 0);
  });

  test("throws error when payment is not found", async () => {
    const { service } = await setup();
    await assert.rejects(() => service.checkStatus("non_existent_ref"), {
      message: /payment not found/i,
    });
  });
});

describe("PaymentService — idempotent fulfillment & concurrency race safety", () => {
  test("repeated webhook calls execute fulfillment exactly once", async () => {
    const { service, sessionService, gateway, operator, plan } = await setup({
      gateway: { secretKey: "race_secret" },
    });
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254711111111",
    });
    const payload = JSON.stringify({
      event: "collection.succeeded",
      data: { checkout_id: init.reference },
    });
    const sig = gateway.createWebhookSignature(payload);

    await service.handleOperatorWebhook(operator.id, "bachs", payload, sig);
    await service.handleOperatorWebhook(operator.id, "bachs", payload, sig);
    await service.handleOperatorWebhook(operator.id, "bachs", payload, sig);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
  });

  test("concurrent webhook and polling requests execute exactly-once fulfillment", async () => {
    const { service, sessionService, gateway, operator, plan } = await setup({
      gateway: { secretKey: "race_secret_2" },
    });
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: "+254711111112",
    });
    gateway.setTransactionStatus(init.reference, {
      status: "success",
      amount: 10000,
      reference: init.reference,
    });
    const payload = JSON.stringify({
      event: "collection.succeeded",
      data: { checkout_id: init.reference },
    });
    const sig = gateway.createWebhookSignature(payload);

    const results = await Promise.all([
      service.handleOperatorWebhook(operator.id, "bachs", payload, sig),
      service.checkStatus(init.reference),
      service.handleOperatorWebhook(operator.id, "bachs", payload, sig),
      service.checkStatus(init.reference),
      service.checkStatus(init.reference),
    ]);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
    for (const res of [results[1], results[3], results[4]]) {
      assert.equal(res.status, "completed");
      assert.ok(res.sessionToken);
    }
  });
});

describe("PaymentService.getUserPayments & getUserPaymentById — customer payment history", () => {
  async function setupHistory() {
    const ctx = await setup();
    const user1 = await ctx.prisma.user.create({
      data: {
        operatorId: ctx.operator.id,
        phone: "+2348011111111",
        email: "user1@example.com",
        role: "CUSTOMER",
      },
    });
    const user2 = await ctx.prisma.user.create({
      data: {
        operatorId: ctx.operator.id,
        phone: "+2348022222222",
        email: "user2@example.com",
        role: "CUSTOMER",
      },
    });
    const plan2 = await ctx.prisma.plan.create({
      data: {
        operatorId: ctx.operator.id,
        routerId: ctx.router.id,
        name: "Weekly Pass",
        description: "7 days",
        price: 2500,
        duration: 10080,
        dataLimit: "25GB",
        speedLimit: "20Mbps",
      },
    });
    const p1 = await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: user1.id,
        planId: ctx.plan.id,
        amount: 100,
        status: "COMPLETED",
        checkoutRequestId: "cr-1",
        paymentReference: "pr-1",
        createdAt: new Date("2026-01-10T10:00:00Z"),
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: user1.id,
        planId: plan2.id,
        amount: 2500,
        status: "COMPLETED",
        checkoutRequestId: "cr-2",
        paymentReference: "pr-2",
        createdAt: new Date("2026-01-20T10:00:00Z"),
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: user2.id,
        planId: ctx.plan.id,
        amount: 100,
        status: "COMPLETED",
        checkoutRequestId: "cr-other",
        paymentReference: "pr-other",
        createdAt: new Date("2026-01-15T10:00:00Z"),
      },
    });
    return { ...ctx, user1, user2, p1 };
  }

  test("returns user-scoped payments ordered by createdAt desc with plan details", async () => {
    const { service, user1 } = await setupHistory();
    const payments = await service.getUserPayments(user1.id);

    assert.equal(payments.length, 2);
    assert.equal(payments[0].amount, 2500);
    assert.equal(payments[0].plan.name, "Weekly Pass");
    assert.equal(payments[1].plan.name, "Basic 1-Hour");
  });

  test("enforces user isolation on getUserPayments and getUserPaymentById", async () => {
    const { service, user1, user2, p1 } = await setupHistory();

    const user1Payments = await service.getUserPayments(user1.id);
    assert.ok(user1Payments.every((p: any) => p.userId === user1.id));

    const ownPayment = await service.getUserPaymentById(user1.id, p1.id);
    assert.equal(ownPayment?.id, p1.id);
    assert.equal(await service.getUserPaymentById(user2.id, p1.id), null);
    assert.deepEqual(await service.getUserPayments("non-existent-user"), []);
  });
});

describe("PaymentService.listPayments — administrative queries & filtering", () => {
  async function setupAdminList() {
    const ctx = await setup();
    const alice = await ctx.prisma.user.create({
      data: {
        operatorId: ctx.operator.id,
        phone: "+2348011111111",
        email: "alice@example.com",
        role: "CUSTOMER",
      },
    });
    const bob = await ctx.prisma.user.create({
      data: {
        operatorId: ctx.operator.id,
        phone: "+2348022222222",
        email: "bob@example.com",
        role: "CUSTOMER",
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: alice.id,
        planId: ctx.plan.id,
        amount: 1000,
        status: "COMPLETED",
        checkoutRequestId: "cr-jan-1",
        createdAt: new Date("2026-01-05T10:00:00Z"),
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: bob.id,
        planId: ctx.plan.id,
        amount: 1000,
        status: "PENDING",
        checkoutRequestId: "cr-jan-2",
        createdAt: new Date("2026-01-15T10:00:00Z"),
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: alice.id,
        planId: ctx.plan.id,
        amount: 1000,
        status: "COMPLETED",
        checkoutRequestId: "cr-feb-1",
        createdAt: new Date("2026-02-10T10:00:00Z"),
      },
    });
    await ctx.prisma.payment.create({
      data: {
        operatorId: ctx.operator.id,
        userId: bob.id,
        planId: ctx.plan.id,
        amount: 500,
        status: "FAILED",
        checkoutRequestId: "cr-feb-failed",
        createdAt: new Date("2026-02-12T10:00:00Z"),
      },
    });
    return ctx;
  }

  test("returns paginated payments with aggregate totals", async () => {
    const { service, operator } = await setupAdminList();
    const page1 = await service.listPayments({
      operatorId: operator.id,
      page: 1,
      limit: 2,
    });

    assert.equal(page1.payments.length, 2);
    assert.deepEqual(page1.pagination, {
      page: 1,
      limit: 2,
      total: 4,
      pages: 2,
    });
    assert.deepEqual(page1.totals, {
      revenue: 2000,
      count: 4,
      pending: 1,
      failed: 1,
    });
  });

  test("filters by status, date range, and customer search", async () => {
    const { service, operator } = await setupAdminList();

    const pendingOnly = await service.listPayments({
      operatorId: operator.id,
      status: "PENDING",
    });
    assert.equal(pendingOnly.payments.length, 1);
    assert.equal(pendingOnly.payments[0].checkoutRequestId, "cr-jan-2");

    const janOnly = await service.listPayments({
      operatorId: operator.id,
      startDate: "2026-01-01T00:00:00Z",
      endDate: "2026-01-31T23:59:59Z",
    });
    assert.equal(janOnly.payments.length, 2);

    const searchBob = await service.listPayments({
      operatorId: operator.id,
      search: "bob@",
    });
    assert.equal(searchBob.payments.length, 2);
  });
});

describe("Payment fulfillment — Seamless In-Session Trial Upgrade", () => {
  test("fulfilling payment upgrades active trial session matching client MAC address", async () => {
    const { prisma, service, sessionService, operator, router, plan } =
      await setup();
    const trialMac = "00:aa:bb:cc:dd:ee";
    await prisma.session.create({
      data: {
        operatorId: operator.id,
        routerId: router.id,
        sessionToken: "trial_token_123",
        macAddress: trialMac,
        status: "ACTIVE",
        isTrial: true,
        startTime: new Date(Date.now() - 3 * 60 * 1000),
        endTime: new Date(Date.now() + 7 * 60 * 1000),
      },
    });

    const init = await service.initiatePayment({
      planId: plan.id,
      amount: plan.price,
      phone: "+254711999888",
      macAddress: trialMac,
    });
    const result = await service.fulfillPayment(init.reference);

    assert.equal(result.sessionToken, "trial_token_123");
    assert.equal(result.alreadyFulfilled, false);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
    assert.equal(listed.sessions[0].isTrial, false);
    assert.equal(listed.sessions[0].planId, plan.id);
  });

  test("fulfillment is idempotent for upgraded trial session", async () => {
    const { prisma, service, sessionService, operator, router, plan } =
      await setup();
    const trialMac = "00:aa:bb:cc:dd:ee";
    await prisma.session.create({
      data: {
        operatorId: operator.id,
        routerId: router.id,
        sessionToken: "trial_token_idem",
        macAddress: trialMac,
        status: "ACTIVE",
        isTrial: true,
        startTime: new Date(Date.now() - 2 * 60 * 1000),
        endTime: new Date(Date.now() + 8 * 60 * 1000),
      },
    });

    const init = await service.initiatePayment({
      planId: plan.id,
      amount: plan.price,
      phone: "+254711999889",
      macAddress: trialMac,
    });
    const res1 = await service.fulfillPayment(init.reference);
    const res2 = await service.fulfillPayment(init.reference);

    assert.equal(res1.sessionToken, "trial_token_idem");
    assert.equal(res1.alreadyFulfilled, false);
    assert.equal(res2.sessionToken, "trial_token_idem");
    assert.equal(res2.alreadyFulfilled, true);

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 1);
  });

  test("fulfilling payment creates new session when trial session is already expired", async () => {
    const { prisma, service, sessionService, operator, router, plan } =
      await setup();
    const trialMac = "00:aa:bb:cc:dd:ee";
    await prisma.session.create({
      data: {
        operatorId: operator.id,
        routerId: router.id,
        sessionToken: "trial_token_old",
        macAddress: trialMac,
        status: "ACTIVE",
        isTrial: true,
        startTime: new Date(Date.now() - 15 * 60 * 1000),
        endTime: new Date(Date.now() - 5 * 60 * 1000),
      },
    });

    const init = await service.initiatePayment({
      planId: plan.id,
      amount: plan.price,
      phone: "+254711999890",
      macAddress: trialMac,
    });
    const result = await service.fulfillPayment(init.reference);

    assert.ok(result.sessionToken);
    assert.notEqual(result.sessionToken, "trial_token_old");

    const listed = await sessionService.listSessions({
      operatorId: operator.id,
    });
    assert.equal(listed.sessions.length, 2);
  });
});
