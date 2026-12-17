import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { createPublicRouter } from "../public";
import { SessionService } from "../../services/sessionService";
import { PaymentService } from "../../services/paymentService";
import { FakeHotspot } from "../../services/hotspotClient";
import { FakePaymentGateway } from "../../test-utils/fakePaymentGateway";

describe("Public Trial Routes - /api/public/trial", () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let fakeGateway: FakePaymentGateway;
  let server: http.Server;
  let baseUrl: string;
  let testRouterId: string;
  let testOperatorId: string;
  const originalEnv = { ...process.env };

  function setup() {
    const mockPrisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const gateway = new FakePaymentGateway({
      secretKey: "trial_webhook_secret",
      referencePrefix: "chk_trial_",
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
      fakeHotspot: hotspot,
      fakeGateway: gateway,
      app,
    };
  }

  before(async () => {
    process.env.NODE_ENV = "development";
    process.env.BACHS_WEBHOOK_SECRET = "trial_webhook_secret";

    const ctx = setup();
    prisma = ctx.prisma;
    fakeHotspot = ctx.fakeHotspot;
    fakeGateway = ctx.fakeGateway;

    server = http.createServer(ctx.app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/public/trial`;

    const operator = await prisma.operator.create({
      data: { name: "Trial Op", slug: `trial-op-${Date.now()}` },
    });
    testOperatorId = operator.id;

    let router = await prisma.router.findFirst({ where: { isActive: true } });
    if (!router) {
      router = await prisma.router.create({
        data: {
          operatorId: testOperatorId,
          name: "Trial Test Router",
          location: "Test Zone",
          host: "10.250.0.1",
          port: 8728,
          username: "admin",
          password: "password",
          isActive: true,
        },
      });
    }
    testRouterId = router.id;
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    fakeHotspot.reset();
  });

  test("POST /api/public/trial/start rejects with 400 when routerId or macAddress missing/invalid", async () => {
    const res1 = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routerId: testRouterId }),
    });
    assert.equal(res1.status, 400);

    const res2 = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: "invalid-mac",
      }),
    });
    assert.equal(res2.status, 400);
  });

  test("POST /api/public/trial/start creates a 10-minute trial session and MikroTik credentials", async () => {
    const uniqueMac = `00:11:22:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}`;

    const res = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: uniqueMac,
        ipAddress: "192.168.88.75",
      }),
    });

    assert.equal(res.status, 201);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.ok(body.data?.session?.id);
    assert.ok(body.data?.session?.sessionToken);

    assert.deepEqual(fakeHotspot.profiles.get("trial_10m"), {
      name: "trial_10m",
      rateLimit: "2M/1M",
      sessionTimeout: "10m",
    });
    const expectedMacUsername = uniqueMac.toUpperCase();
    assert.deepEqual(fakeHotspot.users.get(expectedMacUsername), {
      username: expectedMacUsername,
      password: "",
      profile: "trial_10m",
      disabled: false,
    });
    const activeAfterTrial = await fakeHotspot.getActiveUsers();
    assert.equal(activeAfterTrial.length, 1);
    assert.equal(activeAfterTrial[0].username, expectedMacUsername);
    assert.equal(activeAfterTrial[0].ipAddress, "192.168.88.75");
    assert.equal(body.data.session.durationMinutes, 10);

    const statusRes = await fetch(
      `${baseUrl}/status?macAddress=${encodeURIComponent(uniqueMac)}`
    );
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.data?.status, "ACTIVE");
    assert.equal(statusBody.data?.session?.id, body.data.session.id);
  });

  test("POST /api/public/trial/start rejects with 429 when MAC is in 24-hour cooldown", async () => {
    const cooldownMac = `00:22:33:44:55:${Math.floor(10 + Math.random() * 89)}`;

    const res1 = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: cooldownMac,
      }),
    });
    assert.equal(res1.status, 201);

    const res2 = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: cooldownMac,
      }),
    });

    assert.equal(res2.status, 429);
    const body2 = (await res2.json()) as any;
    assert.equal(body2.success, false);
    assert.equal(body2.inCooldown, true);
    assert.ok(typeof body2.remainingHours === "number");
    assert.ok(typeof body2.remainingMinutes === "number");
  });

  test("GET /api/public/trial/status returns 400 if macAddress is missing or invalid", async () => {
    const res1 = await fetch(`${baseUrl}/status`);
    assert.equal(res1.status, 400);

    const res2 = await fetch(`${baseUrl}/status?macAddress=not-a-mac`);
    assert.equal(res2.status, 400);
  });

  test("GET /api/public/trial/status reports ELIGIBLE, ACTIVE, or COOLDOWN status accurately", async () => {
    const freshMac = Array.from({ length: 6 }, () =>
      Math.floor(Math.random() * 256)
        .toString(16)
        .padStart(2, "0")
    ).join(":");
    await prisma.session.deleteMany({ where: { macAddress: freshMac } });

    const res1 = await fetch(`${baseUrl}/status?macAddress=${freshMac}`);
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.equal(body1.data?.status, "ELIGIBLE");
    assert.equal(body1.data?.isEligible, true);

    await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: freshMac,
      }),
    });

    const res2 = await fetch(`${baseUrl}/status?mac=${freshMac}`);
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as any;
    assert.equal(body2.data?.status, "ACTIVE");
    assert.equal(body2.data?.isEligible, false);
    assert.ok(body2.data?.remainingSeconds > 0);
  });

  test("completing a payment during an active trial upgrades the session and router seamlessly without duplicate sessions", async () => {
    let paidPlan = await prisma.plan.findFirst({
      where: { routerId: testRouterId, isActive: true },
    });
    if (!paidPlan) {
      paidPlan = await prisma.plan.create({
        data: {
          operatorId: testOperatorId,
          name: "1 Hour Fast Pass",
          price: 20,
          duration: 1,
          dataLimit: "Unlimited",
          speedLimit: "10Mbps",
          isActive: true,
          routerId: testRouterId,
        },
      });
    }

    const clientMac = `00:99:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}:${Math.floor(10 + Math.random() * 89)}`;

    const trialRes = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: testRouterId,
        macAddress: clientMac,
      }),
    });
    assert.equal(trialRes.status, 201);
    const trialBody = (await trialRes.json()) as any;
    const initialSessionToken = trialBody.data.session.sessionToken;
    const initialSessionId = trialBody.data.session.id;

    fakeHotspot.seedActiveSession({
      sessionId: "*trial-active",
      username: clientMac.toUpperCase(),
      ipAddress: "192.168.88.75",
      macAddress: clientMac.toLowerCase(),
      bytesIn: 0,
      bytesOut: 0,
      uptime: "1m",
    });

    const paymentUrl = baseUrl.replace("/trial", "/payment");
    const payInitRes = await fetch(paymentUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: paidPlan.id,
        amount: paidPlan.price,
        macAddress: clientMac,
        phone: `+254799${Math.floor(100000 + Math.random() * 899999)}`,
      }),
    });
    assert.equal(payInitRes.status, 200);
    const payInitBody = (await payInitRes.json()) as any;
    const paymentReference = payInitBody.reference;
    assert.ok(paymentReference);

    const webhookUrl = baseUrl.replace(
      "/trial",
      `/payment/webhook/${testOperatorId}/bachs`
    );
    const sendWebhook = async () => {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const rawBody = JSON.stringify({
        event: "collection.succeeded",
        data: {
          checkout_id: paymentReference,
          status: "PAID",
          amount: String(paidPlan!.price),
          metadata: {
            planId: paidPlan!.id,
            macAddress: clientMac,
          },
        },
      });
      return fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bachs-signature": fakeGateway.createWebhookSignature(rawBody),
          "x-bachs-timestamp": timestamp,
        },
        body: rawBody,
      });
    };

    const webhookRes = await sendWebhook();
    assert.equal(webhookRes.status, 200);

    const statusRes = await fetch(`${paymentUrl}/status/${paymentReference}`);
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.data.status, "completed");
    assert.equal(statusBody.data.sessionToken, initialSessionToken);

    const connectRes = await fetch(baseUrl.replace("/trial", "/connect"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken: initialSessionToken }),
    });
    assert.equal(connectRes.status, 200);
    const connectBody = (await connectRes.json()) as any;
    assert.equal(connectBody.data.session.id, initialSessionId);
    assert.equal(connectBody.data.session.plan, paidPlan.name);

    const trialStatusRes = await fetch(
      `${baseUrl}/status?macAddress=${encodeURIComponent(clientMac)}`
    );
    assert.equal(trialStatusRes.status, 200);
    const trialStatusBody = (await trialStatusRes.json()) as any;
    assert.equal(trialStatusBody.data?.status, "COOLDOWN");

    const remainingMs =
      new Date(connectBody.data.session.endTime).getTime() - Date.now();
    assert.ok(
      remainingMs > 50 * 60 * 1000,
      "Expiration should be ~1 hour in the future"
    );

    const expectedMacUsername = clientMac.toUpperCase();
    assert.equal(
      fakeHotspot.users.get(expectedMacUsername)?.profile,
      `plan_${paidPlan.id}`
    );
    assert.equal(fakeHotspot.users.size, 1);
    assert.equal(fakeHotspot.rateLimits.get(expectedMacUsername), "10M/10M");
    assert.equal(fakeHotspot.activeSessions.has("*trial-active"), true);

    const secondWebhookRes = await sendWebhook();
    assert.equal(secondWebhookRes.status, 200);
    const secondStatusRes = await fetch(
      `${paymentUrl}/status/${paymentReference}`
    );
    const secondStatusBody = (await secondStatusRes.json()) as any;
    assert.equal(secondStatusBody.data.sessionToken, initialSessionToken);
  });

  test("POST /api/public/trial/start returns 503 when operator is SOFT_LOCKED", async () => {
    const lockedOperator = await prisma.operator.create({
      data: {
        name: "Locked Trial Op",
        slug: `locked-trial-op-${Date.now()}`,
        subscriptionStatus: "SOFT_LOCKED",
      },
    });
    const lockedRouter = await prisma.router.create({
      data: {
        operatorId: lockedOperator.id,
        name: "Locked Router",
        location: "Locked Zone",
        host: "10.250.0.99",
        port: 8728,
        username: "admin",
        password: "password",
        isActive: true,
      },
    });

    const res = await fetch(`${baseUrl}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: lockedRouter.id,
        macAddress: "aa:bb:cc:dd:ee:77",
        ipAddress: "10.5.50.77",
      }),
    });

    assert.equal(res.status, 503);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "SERVICE_UNAVAILABLE");
    assert.equal(fakeHotspot.users.size, 0);
  });

  test("POST /api/public/connect ensures MikroTik active login when ipAddress is provided", async () => {
    const paidPlan = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: "2 Hour Paid Pass",
        price: 500,
        duration: 2,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
        routerId: testRouterId,
      },
    });
    const session = await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        planId: paidPlan.id,
        routerId: testRouterId,
        sessionToken: "paid_connect_tok_1",
        macAddress: "aa:bb:cc:dd:ee:66",
        ipAddress: null,
        endTime: new Date(Date.now() + 7200_000),
        status: "ACTIVE",
      },
    });

    const connectUrl = baseUrl.replace("/trial", "/connect");
    const res = await fetch(connectUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        ipAddress: "10.5.50.66",
        macAddress: "AA:BB:CC:DD:EE:66",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);

    const activeUsers = await fakeHotspot.getActiveUsers();
    assert.equal(activeUsers.length, 1);
    assert.equal(activeUsers[0].username, "AA:BB:CC:DD:EE:66");
    assert.equal(activeUsers[0].ipAddress, "10.5.50.66");
    assert.equal(activeUsers[0].macAddress, "aa:bb:cc:dd:ee:66");
  });
});
