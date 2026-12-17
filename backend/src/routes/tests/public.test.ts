import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { FakePaymentGateway } from "../../test-utils/fakePaymentGateway";
import { createPublicRouter } from "../public";
import { SessionService } from "../../services/sessionService";
import { PaymentService } from "../../services/paymentService";
import { FakeHotspot } from "../../services/hotspotClient";

describe("Public Payment Routes - POST /api/public/payment", () => {
  let prisma: MockPrismaClient;
  let fakeGateway: FakePaymentGateway;
  let fakeHotspot: FakeHotspot;
  let server: http.Server;
  let baseUrl: string;
  let testPlanId: string;
  let testOperatorId: string;
  const originalEnv = { ...process.env };

  function setup() {
    const mockPrisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const gateway = new FakePaymentGateway({
      secretKey: "bachs_public_test_secret",
      referencePrefix: "chk_mock_",
      defaultStatus: "pending",
    });
    const sessionService = new SessionService(mockPrisma, () => hotspot);
    const gatewayResolver = {
      resolveForOperator: async () => ({ gateway, provider: "bachs" as const }),
      resolveForWebhook: async () => ({ gateway, provider: "bachs" as const }),
    };
    const paymentService = new PaymentService(
      mockPrisma,
      gateway,
      sessionService,
      gatewayResolver as any
    );
    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use(express.urlencoded({ extended: true }));
    app.use(
      "/api/public",
      createPublicRouter({ prisma: mockPrisma, sessionService, paymentService })
    );
    return {
      prisma: mockPrisma,
      fakeGateway: gateway,
      fakeHotspot: hotspot,
      app,
    };
  }

  before(async () => {
    process.env.NODE_ENV = "development";
    process.env.BACHS_WEBHOOK_SECRET = "bachs_public_test_secret";

    const ctx = setup();
    prisma = ctx.prisma;
    fakeGateway = ctx.fakeGateway;
    fakeHotspot = ctx.fakeHotspot;

    server = http.createServer(ctx.app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/public`;

    const operator = await prisma.operator.create({
      data: { name: "Public Test Op", slug: `public-op-${Date.now()}` },
    });
    testOperatorId = operator.id;

    const router = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Public Test Router",
        location: "Test Zone",
        host: "10.250.0.10",
        port: 8728,
        username: "admin",
        password: "password",
        isActive: true,
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "Public Test Plan",
        price: 20,
        duration: 1,
        dataLimit: "1GB",
        speedLimit: "10Mbps",
        routerId: router.id,
        isActive: true,
      },
    });
    testPlanId = plan.id;
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test("POST /api/public/payment initiates Bachs payment and returns reference in mock mode", async () => {
    const testPhone = `+2547${Math.floor(10000000 + Math.random() * 90000000)}`;

    const res = await fetch(`${baseUrl}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: testPhone,
        planId: testPlanId,
        amount: 20,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;

    const reference = body.reference || body.data?.reference;
    const accessCode = body.access_code || body.data?.access_code;

    assert.ok(reference, "Expected reference in response");
    assert.ok(accessCode, "Expected access_code in response");
    assert.match(reference, /^chk_mock_/);

    const statusRes = await fetch(`${baseUrl}/payment/status/${reference}`);
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.data.status, "pending");
  });

  test("POST /api/public/payment/webhook updates payment and creates session on valid collection.succeeded", async () => {
    const crypto = await import("crypto");
    const secret =
      process.env.BACHS_WEBHOOK_SECRET || "bachs_public_test_secret";
    const testReference = "chk_webhook_" + Date.now();

    const user = await prisma.user.create({
      data: {
        phone: `+2547${Math.floor(10000000 + Math.random() * 90000000)}`,
        role: "CUSTOMER",
      },
    });

    const payment = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: user.id,
        planId: testPlanId,
        amount: 20,
        status: "PENDING",
        checkoutRequestId: testReference,
      },
    });

    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = {
      event: "collection.succeeded",
      data: {
        checkout_id: testReference,
        status: "PAID",
        amount: "20.00",
        metadata: {
          planId: testPlanId,
          paymentId: payment.id,
        },
      },
    };
    const rawBody = JSON.stringify(payload);
    const signature = fakeGateway.createWebhookSignature(rawBody);

    const res = await fetch(
      `${baseUrl}/payment/webhook/${testOperatorId}/bachs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bachs-signature": signature,
          "x-bachs-timestamp": timestamp,
        },
        body: rawBody,
      }
    );

    assert.equal(res.status, 200);

    const statusRes = await fetch(`${baseUrl}/payment/status/${testReference}`);
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.data.status, "completed");
    assert.ok(
      statusBody.data.sessionToken,
      "Expected active sessionToken to be returned"
    );

    const connectRes = await fetch(`${baseUrl}/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken: statusBody.data.sessionToken }),
    });
    assert.equal(connectRes.status, 200);
    const connectBody = (await connectRes.json()) as any;
    assert.equal(connectBody.success, true);
    assert.equal(connectBody.data.session.plan, "Public Test Plan");
    assert.deepEqual(fakeHotspot.users.get(statusBody.data.sessionToken), {
      username: statusBody.data.sessionToken,
      password: statusBody.data.sessionToken,
      profile: `plan_${testPlanId}`,
      disabled: false,
    });
  });

  test("POST /api/public/payment/webhook provisions uppercase MAC hotspot user when macAddress is present", async () => {
    const testReference = "chk_webhook_mac_" + Date.now();
    const user = await prisma.user.create({
      data: {
        phone: `+2547${Math.floor(10000000 + Math.random() * 90000000)}`,
        role: "CUSTOMER",
      },
    });
    const payment = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: user.id,
        planId: testPlanId,
        amount: 20,
        status: "PENDING",
        checkoutRequestId: testReference,
        macAddress: "aa:bb:cc:dd:ee:12",
      },
    });

    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      event: "collection.succeeded",
      data: {
        checkout_id: testReference,
        status: "PAID",
        amount: "20.00",
        metadata: {
          planId: testPlanId,
          paymentId: payment.id,
          macAddress: "aa-bb-cc-dd-ee-12",
        },
      },
    });

    const res = await fetch(
      `${baseUrl}/payment/webhook/${testOperatorId}/bachs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bachs-signature": fakeGateway.createWebhookSignature(rawBody),
          "x-bachs-timestamp": timestamp,
        },
        body: rawBody,
      }
    );

    assert.equal(res.status, 200);
    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:12"), {
      username: "AA:BB:CC:DD:EE:12",
      password: "",
      profile: `plan_${testPlanId}`,
      disabled: false,
    });
  });

  test("GET /api/public/payment/status/:checkoutRequestId returns pending status for pending payment", async () => {
    const testRef = "ref_pending_" + Date.now();
    const user = await prisma.user.create({
      data: {
        phone: `+2547${Math.floor(10000000 + Math.random() * 90000000)}`,
        role: "CUSTOMER",
      },
    });

    await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: user.id,
        planId: testPlanId,
        amount: 20,
        status: "PENDING",
        checkoutRequestId: testRef,
      },
    });

    const res = await fetch(`${baseUrl}/payment/status/${testRef}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;

    assert.equal(body.success, true);
    assert.equal(body.data.status, "pending");
    assert.equal(body.data.amount, 20);
  });

  test("GET /api/public/payment/status/:checkoutRequestId returns completed status and sessionToken for completed payment with existing session", async () => {
    const testRef = "ref_completed_" + Date.now();
    const user = await prisma.user.create({
      data: {
        phone: `+2547${Math.floor(10000000 + Math.random() * 90000000)}`,
        role: "CUSTOMER",
      },
    });

    await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: user.id,
        planId: testPlanId,
        amount: 20,
        status: "COMPLETED",
        checkoutRequestId: testRef,
        paymentReference: testRef,
      },
    });

    const existingSession = await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        userId: user.id,
        planId: testPlanId,
        sessionToken: "token_" + Date.now(),
        status: "ACTIVE",
      },
    });

    const res = await fetch(`${baseUrl}/payment/status/${testRef}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;

    assert.equal(body.success, true);
    assert.equal(body.data.status, "completed");
    assert.equal(body.data.sessionToken, existingSession.sessionToken);
  });

  test("GET /api/public/payment/status/:checkoutRequestId returns 404 for unknown reference", async () => {
    const res = await fetch(`${baseUrl}/payment/status/unknown_ref_12345`);
    assert.equal(res.status, 404);
  });

  test("POST /api/public/payment rejects missing phone and email with 400 and succeeds with email only", async () => {
    const missingContactRes = await fetch(`${baseUrl}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: testPlanId,
        amount: 25,
      }),
    });
    assert.equal(missingContactRes.status, 400);

    const res = await fetch(`${baseUrl}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "guest@majal.test",
        planId: testPlanId,
        amount: 25,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    const reference = body.reference || body.data?.reference;
    assert.ok(reference);
  });

  test("Full payment-to-connection flow completes in dev mode", async () => {
    const crypto = await import("crypto");
    const secret =
      process.env.BACHS_WEBHOOK_SECRET || "bachs_public_test_secret";

    const initRes = await fetch(`${baseUrl}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "flow@majal.test",
        planId: testPlanId,
        amount: 50,
      }),
    });
    assert.equal(initRes.status, 200);
    const initBody = (await initRes.json()) as any;
    const reference = initBody.reference || initBody.data?.reference;
    const accessCode = initBody.access_code || initBody.data?.access_code;
    assert.ok(reference);
    assert.ok(accessCode);

    const statusPendingRes = await fetch(
      `${baseUrl}/payment/status/${reference}`
    );
    assert.equal(statusPendingRes.status, 200);
    const statusPendingBody = (await statusPendingRes.json()) as any;
    assert.equal(statusPendingBody.data.status, "pending");

    const timestamp = String(Math.floor(Date.now() / 1000));
    const webhookPayload = {
      event: "collection.succeeded",
      data: {
        checkout_id: reference,
        status: "PAID",
        amount: "50.00",
        metadata: {
          planId: testPlanId,
        },
      },
    };
    const rawBody = JSON.stringify(webhookPayload);
    const signature = fakeGateway.createWebhookSignature(rawBody);

    const webhookRes = await fetch(
      `${baseUrl}/payment/webhook/${testOperatorId}/bachs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bachs-signature": signature,
          "x-bachs-timestamp": timestamp,
        },
        body: rawBody,
      }
    );
    assert.equal(webhookRes.status, 200);

    const statusCompletedRes = await fetch(
      `${baseUrl}/payment/status/${reference}`
    );
    assert.equal(statusCompletedRes.status, 200);
    const statusCompletedBody = (await statusCompletedRes.json()) as any;
    assert.equal(statusCompletedBody.data.status, "completed");
    const sessionToken = statusCompletedBody.data.sessionToken;
    assert.ok(sessionToken);

    const connectRes = await fetch(`${baseUrl}/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken }),
    });
    assert.equal(connectRes.status, 200);
    const connectBody = (await connectRes.json()) as any;
    assert.equal(connectBody.success, true);
    assert.ok(connectBody.data.session.plan);
    assert.ok(connectBody.data.session.endTime);
  });

  test("GET /api/public/routers returns active routers without exposing credentials", async () => {
    const activeRouter = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Public Test Active Router",
        location: "Downtown Branch",
        host: "192.168.10.1",
        port: 8728,
        username: "admin_active",
        password: "secret_password_123",
        isActive: true,
      },
    });

    const inactiveRouter = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Public Test Inactive Router",
        location: "Old Branch",
        host: "192.168.10.2",
        port: 8728,
        username: "admin_inactive",
        password: "secret_password_456",
        isActive: false,
      },
    });

    const res = await fetch(`${baseUrl}/routers?operatorId=${testOperatorId}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));

    const foundActive = body.data.find((r: any) => r.id === activeRouter.id);
    const foundInactive = body.data.find(
      (r: any) => r.id === inactiveRouter.id
    );

    assert.ok(
      foundActive,
      "Active router should be returned in public routers list"
    );
    assert.equal(
      foundInactive,
      undefined,
      "Inactive router should NOT be returned"
    );
    assert.equal(foundActive.name, "Public Test Active Router");
    assert.equal(foundActive.location, "Downtown Branch");
    assert.equal(
      foundActive.password,
      undefined,
      "Password must not be exposed"
    );
    assert.equal(foundActive.host, undefined, "Host must not be exposed");
  });

  test("GET /api/public/plans filters by routerId and router query params", async () => {
    const routerA = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Router Alpha",
        location: "North Zone",
        host: "10.0.1.1",
        port: 8728,
        username: "admin",
        password: "password",
        isActive: true,
      },
    });

    const routerB = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: "Router Beta",
        location: "South Zone",
        host: "10.0.2.1",
        port: 8728,
        username: "admin",
        password: "password",
        isActive: true,
      },
    });

    const planA = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "Plan Alpha Only",
        price: 30,
        duration: 2,
        dataLimit: "2GB",
        speedLimit: "5Mbps",
        isActive: true,
        routerId: routerA.id,
      },
    });

    const planB = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "Plan Beta Only",
        price: 60,
        duration: 5,
        dataLimit: "5GB",
        speedLimit: "10Mbps",
        isActive: true,
        routerId: routerB.id,
      },
    });

    const resId = await fetch(`${baseUrl}/plans?routerId=${routerA.id}`);
    assert.equal(resId.status, 200);
    const bodyId = (await resId.json()) as any;
    assert.equal(bodyId.success, true);
    assert.ok(bodyId.data.some((p: any) => p.id === planA.id));
    assert.ok(!bodyId.data.some((p: any) => p.id === planB.id));

    const resName = await fetch(
      `${baseUrl}/plans?operatorId=${testOperatorId}&router=${encodeURIComponent("Router Alpha")}`
    );
    assert.equal(resName.status, 200);
    const bodyName = (await resName.json()) as any;
    assert.equal(bodyName.success, true);
    assert.ok(bodyName.data.some((p: any) => p.id === planA.id));
    assert.ok(!bodyName.data.some((p: any) => p.id === planB.id));

    const resLoc = await fetch(
      `${baseUrl}/plans?operatorId=${testOperatorId}&router=${encodeURIComponent("South Zone")}`
    );
    assert.equal(resLoc.status, 200);
    const bodyLoc = (await resLoc.json()) as any;
    assert.equal(bodyLoc.success, true);
    assert.ok(bodyLoc.data.some((p: any) => p.id === planB.id));
    assert.ok(!bodyLoc.data.some((p: any) => p.id === planA.id));

    const resUnrec = await fetch(
      `${baseUrl}/plans?router=NonexistentLocation12345`
    );
    assert.equal(resUnrec.status, 200);
    const bodyUnrec = (await resUnrec.json()) as any;
    assert.equal(bodyUnrec.success, true);
    assert.equal(bodyUnrec.data.length, 0);
  });
});
