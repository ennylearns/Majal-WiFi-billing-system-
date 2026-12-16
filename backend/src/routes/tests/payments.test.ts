import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import jwt from "jsonwebtoken";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { FakePaymentGateway } from "../../test-utils/fakePaymentGateway";
import { createPaymentsRouter } from "../payments";
import { createAdminRouter } from "../admin";
import { PaymentService } from "../../services/paymentService";
import { SessionService } from "../../services/sessionService";
import { FakeHotspot } from "../../services/hotspotClient";

describe("Payment History & Admin Payment Queries - Integration Tests", () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let adminBaseUrl: string;

  let adminUser: any;
  let adminToken: string;

  let customer1: any;
  let customer1Token: string;

  let customer2: any;

  let testRouter: any;
  let plan1: any;
  let plan2: any;

  let payment1Customer1: any;
  let payment2Customer1: any;
  let payment1Customer2: any;
  let baseTime: number;

  const originalEnv = { ...process.env };
  const JWT_SECRET = "test_jwt_secret_payments_issue_04";

  before(async () => {
    process.env.NODE_ENV = "development";
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const sessionService = new SessionService(prisma, () => hotspot);
    const paymentService = new PaymentService(
      prisma,
      new FakePaymentGateway(),
      sessionService
    );

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use("/api/payments", createPaymentsRouter({ prisma, paymentService }));
    app.use("/api/admin", createAdminRouter({ prisma, paymentService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;

    const operator = await prisma.operator.create({
      data: { name: "Payments Test Op", slug: `pay-op-${Date.now()}` },
    });
    const testOperatorId = operator.id;

    adminUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254700${Math.floor(100000 + Math.random() * 900000)}`,
        role: "OPERATOR",
        isActive: true,
      },
    });
    adminToken = jwt.sign(
      { userId: adminUser.id, role: "OPERATOR", operatorId: testOperatorId },
      JWT_SECRET
    );

    customer1 = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254711${Math.floor(100000 + Math.random() * 900000)}`,
        email: `cust1_${Date.now()}@example.com`,
        role: "CUSTOMER",
        isActive: true,
      },
    });
    customer1Token = jwt.sign(
      { userId: customer1.id, role: "CUSTOMER", operatorId: testOperatorId },
      JWT_SECRET
    );

    customer2 = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254722${Math.floor(100000 + Math.random() * 900000)}`,
        email: `cust2_${Date.now()}@example.com`,
        role: "CUSTOMER",
        isActive: true,
      },
    });

    testRouter = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Payment Test Router",
        location: "Zone 1",
        host: "192.168.88.10",
        port: 8728,
        username: "admin",
        password: "password123",
      },
    });

    plan1 = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "Speedy Hourly",
        description: "1 hour access",
        price: 50,
        duration: 60,
        dataLimit: "1GB",
        speedLimit: "5Mbps",
        routerId: testRouter.id,
      },
    });

    plan2 = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "Speedy Daily",
        description: "24 hours access",
        price: 200,
        duration: 1440,
        dataLimit: "10GB",
        speedLimit: "10Mbps",
        routerId: testRouter.id,
      },
    });

    baseTime = Date.now() + 1_000_000;

    payment1Customer1 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer1.id,
        planId: plan1.id,
        amount: 50,
        status: "PENDING",
        checkoutRequestId: `cr_c1_1_${Date.now()}`,
        paymentReference: `pr_c1_1_${Date.now()}`,
        paymentMethod: "PAYSTACK",
        createdAt: new Date(baseTime + 10_000),
      },
    });

    payment1Customer2 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer2.id,
        planId: plan1.id,
        amount: 50,
        status: "COMPLETED",
        checkoutRequestId: `cr_c2_1_${Date.now()}`,
        paymentReference: `pr_c2_1_${Date.now()}`,
        paymentMethod: "PAYSTACK",
        createdAt: new Date(baseTime + 20_000),
      },
    });

    payment2Customer1 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer1.id,
        planId: plan2.id,
        amount: 200,
        status: "COMPLETED",
        checkoutRequestId: `cr_c1_2_${Date.now()}`,
        paymentReference: `pr_c1_2_${Date.now()}`,
        paymentMethod: "PAYSTACK",
        createdAt: new Date(baseTime + 30_000),
      },
    });
  });

  after(async () => {
    process.env = originalEnv;
    await prisma.payment.deleteMany({
      where: {
        id: {
          in: [
            payment1Customer1.id,
            payment2Customer1.id,
            payment1Customer2.id,
          ],
        },
      },
    });
    await prisma.plan.deleteMany({
      where: { id: { in: [plan1.id, plan2.id] } },
    });
    await prisma.router.deleteMany({
      where: { id: testRouter.id },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [adminUser.id, customer1.id, customer2.id] } },
    });

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  test("GET /api/admin/payments rejects unauthenticated requests with 401", async () => {
    const res = await fetch(`${adminBaseUrl}/payments`);
    assert.equal(res.status, 401);
  });

  test("GET /api/admin/payments rejects customer accounts with 403", async () => {
    const res = await fetch(`${adminBaseUrl}/payments`, {
      headers: { Authorization: `Bearer ${customer1Token}` },
    });
    assert.equal(res.status, 403);
  });

  test("GET /api/admin/payments delegates to service and returns structured paginated response", async () => {
    const res = await fetch(`${adminBaseUrl}/payments`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data.payments));
    assert.ok(body.data.pagination);
    assert.equal(typeof body.data.pagination.page, "number");
    assert.equal(typeof body.data.pagination.limit, "number");
    assert.equal(typeof body.data.pagination.total, "number");
    assert.equal(typeof body.data.pagination.pages, "number");

    assert.ok(body.totals || body.data.totals);
    const totals = body.totals || body.data.totals;
    assert.equal(typeof totals.revenue, "number");
    assert.equal(typeof totals.count, "number");
    assert.equal(typeof totals.pending, "number");
    assert.equal(typeof totals.failed, "number");
    assert.ok(totals.count >= 3);
  });

  test("GET /api/admin/payments supports pagination with page and limit parameters", async () => {
    const res = await fetch(`${adminBaseUrl}/payments?page=1&limit=1`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.payments.length, 1);
    assert.equal(body.data.pagination.page, 1);
    assert.equal(body.data.pagination.limit, 1);
    assert.ok(body.data.pagination.total >= 3);
  });

  test("GET /api/admin/payments filters by payment status", async () => {
    const resPending = await fetch(`${adminBaseUrl}/payments?status=PENDING`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resPending.status, 200);
    const bodyPending: any = await resPending.json();
    assert.ok(
      bodyPending.data.payments.some((p: any) => p.id === payment1Customer1.id)
    );
    assert.ok(
      !bodyPending.data.payments.some((p: any) => p.id === payment2Customer1.id)
    );

    const resCompleted = await fetch(
      `${adminBaseUrl}/payments?status=COMPLETED`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(resCompleted.status, 200);
    const bodyCompleted: any = await resCompleted.json();
    assert.ok(
      bodyCompleted.data.payments.some(
        (p: any) => p.id === payment2Customer1.id
      )
    );
    assert.ok(
      !bodyCompleted.data.payments.some(
        (p: any) => p.id === payment1Customer1.id
      )
    );
  });

  test("GET /api/admin/payments filters by date range (startDate & endDate)", async () => {
    const startDate = new Date(baseTime + 25_000).toISOString();
    const endDate = new Date(baseTime + 35_000).toISOString();
    const res = await fetch(
      `${adminBaseUrl}/payments?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.ok(
      body.data.payments.some((p: any) => p.id === payment2Customer1.id)
    );
    assert.ok(
      !body.data.payments.some((p: any) => p.id === payment1Customer1.id)
    );
  });

  test("GET /api/admin/payments filters by customer search", async () => {
    const resEmail = await fetch(
      `${adminBaseUrl}/payments?search=${encodeURIComponent(customer1.email)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(resEmail.status, 200);
    const bodyEmail: any = await resEmail.json();
    assert.ok(bodyEmail.data.payments.length > 0);
    assert.ok(
      bodyEmail.data.payments.every((p: any) => p.userId === customer1.id)
    );

    const phoneSub = customer2.phone.slice(-5);
    const resPhone = await fetch(
      `${adminBaseUrl}/payments?search=${phoneSub}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(resPhone.status, 200);
    const bodyPhone: any = await resPhone.json();
    assert.ok(bodyPhone.data.payments.length > 0);
    assert.ok(
      bodyPhone.data.payments.every((p: any) => p.userId === customer2.id)
    );
  });
});

describe("POST /api/payments/webhook - Integration Tests", () => {
  const originalEnv = { ...process.env };
  const JWT_SECRET = "test_jwt_secret_webhook_route";

  async function setupWebhookApp() {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = JWT_SECRET;

    const prisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const gateway = new FakePaymentGateway({
      secretKey: "fake_webhook_http_secret",
    });
    const sessionService = new SessionService(prisma, () => hotspot);
    const paymentService = new PaymentService(prisma, gateway, sessionService);

    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use("/api/payments", createPaymentsRouter({ prisma, paymentService }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const webhookBaseUrl = `http://127.0.0.1:${port}/api/payments`;

    const operator = await prisma.operator.create({
      data: { name: "Webhook Op", slug: `wh-op-${Date.now()}` },
    });
    const router = await prisma.router.create({
      data: {
        operatorId: operator.id,
        name: "Webhook Test Router",
        location: "Zone W",
        host: "192.168.88.20",
        port: 8728,
        username: "admin",
        password: "password123",
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: operator.id,
        name: "Webhook Plan",
        description: "1 hour",
        price: 100,
        duration: 60,
        dataLimit: "1GB",
        speedLimit: "5Mbps",
        routerId: router.id,
      },
    });

    const close = () =>
      new Promise<void>((resolve, reject) => {
        process.env = originalEnv;
        server.close((err) => (err ? reject(err) : resolve()));
      });

    return {
      prisma,
      gateway,
      sessionService,
      paymentService,
      webhookBaseUrl,
      operator,
      plan,
      close,
    };
  }

  test("POST /api/payments/webhook rejects invalid signature with 401", async () => {
    const ctx = await setupWebhookApp();
    try {
      const rawBody = JSON.stringify({
        event: "collection.succeeded",
        data: { checkout_id: "chk_invalid_sig" },
      });

      const res = await fetch(`${ctx.webhookBaseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Bachs-Signature": "bad_signature",
        },
        body: rawBody,
      });
      assert.equal(res.status, 401);
    } finally {
      await ctx.close();
    }
  });

  test("POST /api/payments/webhook fulfills once across dual-fired collection.succeeded and checkout.completed", async () => {
    const ctx = await setupWebhookApp();
    try {
      const init = await ctx.paymentService.initiatePayment({
        planId: ctx.plan.id,
        amount: ctx.plan.price,
        phone: "+254733111222",
      });

      const collectionBody = JSON.stringify({
        event: "collection.succeeded",
        data: { checkout_id: init.reference },
      });
      const res1 = await fetch(`${ctx.webhookBaseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Bachs-Signature":
            ctx.gateway.createWebhookSignature(collectionBody),
        },
        body: collectionBody,
      });
      assert.equal(res1.status, 200);

      const checkoutBody = JSON.stringify({
        event: "checkout.completed",
        data: { checkout_id: init.reference },
      });
      const res2 = await fetch(`${ctx.webhookBaseUrl}/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Bachs-Signature-V2":
            ctx.gateway.createWebhookSignature(checkoutBody),
        },
        body: checkoutBody,
      });
      assert.equal(res2.status, 200);

      const status = await ctx.paymentService.checkStatus(init.reference);
      assert.equal(status.status, "completed");
      assert.ok(status.sessionToken);

      const listed = await ctx.sessionService.listSessions({
        operatorId: ctx.operator.id,
      });
      assert.equal(listed.sessions.length, 1);
      assert.equal(listed.sessions[0].sessionToken, status.sessionToken);
    } finally {
      await ctx.close();
    }
  });

  test("createPaymentsRouter({ prisma }) uses injected prisma without falling back to defaultPrisma", async () => {
    const mockPrisma = createMockPrisma();
    const operator = await mockPrisma.operator.create({
      data: { name: "Isolated Op", slug: "isolated-op" },
    });
    const plan = await mockPrisma.plan.create({
      data: {
        operatorId: operator.id,
        name: "Isolated Plan",
        price: 500,
        duration: 60,
        dataLimit: "Unlimited",
        speedLimit: "5M/5M",
        isActive: true,
      },
    });
    const app = express();
    app.use(express.json());
    app.use("/api/payments", createPaymentsRouter({ prisma: mockPrisma }));

    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, resolve));
    const port = (srv.address() as AddressInfo).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: "+2348012345678",
          planId: plan.id,
          amount: 500,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        code?: string;
        error?: string;
      };
      assert.equal(res.status, 400);
      assert.equal(data.code, "GATEWAY_NOT_CONFIGURED");

      const user = await mockPrisma.user.create({
        data: {
          operatorId: operator.id,
          phone: "+2348012345678",
          role: "CUSTOMER",
          isActive: true,
        },
      });
      await mockPrisma.payment.create({
        data: {
          operatorId: operator.id,
          userId: user.id,
          planId: plan.id,
          amount: 500,
          paymentReference: "REF-COMPLETED-MOCK",
          paymentMethod: "BACHS",
          status: "COMPLETED",
        },
      });
      await mockPrisma.session.create({
        data: {
          operatorId: operator.id,
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-from-mock-prisma",
          status: "ACTIVE",
          endTime: new Date(Date.now() + 3_600_000),
        },
      });

      const statusRes = await fetch(
        `http://127.0.0.1:${port}/api/payments/status/REF-COMPLETED-MOCK`
      );
      assert.equal(statusRes.status, 200);
      const statusData = (await statusRes.json()) as {
        success: boolean;
        data: { status: string; sessionToken?: string };
      };
      assert.equal(statusData.data.status, "completed");
      assert.equal(statusData.data.sessionToken, "tok-from-mock-prisma");
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
