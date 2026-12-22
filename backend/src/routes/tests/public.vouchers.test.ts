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
import { SubscriptionService } from "../../services/subscriptionService";
import { VoucherService } from "../../services/voucherService";
import { FakeHotspot } from "../../services/hotspotClient";

describe("Public Voucher Redemption API - /api/public/vouchers/redeem", () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let fakeHotspot2: FakeHotspot;
  let server: http.Server;
  let baseUrl: string;
  let now: Date;
  let operatorId: string;
  let operatorSlug: string;
  let router1Id: string;
  let router2Id: string;
  let planId: string;
  let globalPlanId: string;
  let sessionService: SessionService;
  let voucherService: VoucherService;
  let rateLimitStore: Map<string, number[]>;

  before(async () => {
    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot({ host: "10.250.0.2", username: "admin" });
    fakeHotspot2 = new FakeHotspot({ host: "10.250.0.3", username: "admin" });
    now = new Date("2026-12-20T12:00:00.000Z");
    rateLimitStore = new Map<string, number[]>();

    const subscriptionService = new SubscriptionService(prisma);
    sessionService = new SessionService(
      prisma,
      (creds) => (creds.host === "10.250.0.3" ? fakeHotspot2 : fakeHotspot),
      subscriptionService
    );
    voucherService = new VoucherService(prisma, {
      now: () => now,
      sessionService,
      subscriptionService,
    });

    const app = express();
    app.use(express.json());
    app.use(
      "/api/public",
      createPublicRouter({
        prisma,
        sessionService,
        subscriptionService,
        voucherService,
        now: () => now,
        voucherRedeemRateLimitStore: rateLimitStore,
      })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/public`;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    prisma._reset();
    fakeHotspot.reset();
    fakeHotspot2.reset();
    rateLimitStore.clear();
    now = new Date("2026-12-20T12:00:00.000Z");

    const operator = await prisma.operator.create({
      data: {
        name: "Alpha WiFi",
        slug: "alpha-wifi",
        billingExempt: true,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
      },
    });
    operatorId = operator.id;
    operatorSlug = operator.slug;

    const router1 = await prisma.router.create({
      data: {
        operatorId,
        name: "Alpha Lobby",
        location: "Main Hall",
        host: "10.250.0.2",
        port: 8728,
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    router1Id = router1.id;

    const router2 = await prisma.router.create({
      data: {
        operatorId,
        name: "Alpha Rooftop",
        location: "Floor 3",
        host: "10.250.0.3",
        port: 8728,
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    router2Id = router2.id;

    const plan = await prisma.plan.create({
      data: {
        operatorId,
        routerId: router1Id,
        name: "Daily 24h",
        price: 500,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
      },
    });
    planId = plan.id;

    const globalPlan = await prisma.plan.create({
      data: {
        operatorId,
        routerId: null,
        name: "Global Weekly",
        price: 2000,
        duration: 168,
        dataLimit: "Unlimited",
        speedLimit: "15Mbps",
        isActive: true,
      },
    });
    globalPlanId = globalPlan.id;
  });

  async function seedVoucher(
    overrides: {
      code?: string;
      routerId?: string;
      planId?: string;
      status?: "UNUSED" | "REDEEMED";
      expiresAt?: Date | null;
    } = {}
  ) {
    const targetRouterId = overrides.routerId ?? router1Id;
    const targetPlanId = overrides.planId ?? planId;
    const batch = await prisma.voucherBatch.create({
      data: {
        operatorId,
        planId: targetPlanId,
        routerId: targetRouterId,
        quantity: 1,
        expiresAt: overrides.expiresAt ?? null,
      },
    });
    return prisma.voucher.create({
      data: {
        operatorId,
        batchId: batch.id,
        planId: targetPlanId,
        routerId: targetRouterId,
        code: overrides.code ?? "A7K9",
        status: overrides.status ?? "UNUSED",
        expiresAt: overrides.expiresAt ?? null,
      },
    });
  }

  test("redeems an UNUSED voucher (case-insensitive, trimmed), creates wall-clock session with userId null, and provisions Hotspot keyed by uppercase MAC", async () => {
    const voucher = await seedVoucher({ code: "A7K9" });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "  a7k9  ",
        routerId: router1Id,
        slug: operatorSlug,
        macAddress: "aa:bb:cc:dd:ee:01",
        ipAddress: "192.168.88.50",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.voucherCode, "A7K9");
    assert.equal(body.data.transferred, false);
    assert.ok(body.data.sessionToken);
    assert.equal(body.data.plan.id, planId);
    assert.equal(body.data.plan.name, "Daily 24h");
    assert.equal(body.data.startTime, "2026-12-20T12:00:00.000Z");
    assert.equal(body.data.endTime, "2026-12-21T12:00:00.000Z");

    const updatedVoucher = await prisma.voucher.findUnique({
      where: { id: voucher.id },
    });
    assert.equal(updatedVoucher?.status, "REDEEMED");
    assert.ok(updatedVoucher?.sessionId);
    assert.equal(
      updatedVoucher?.redeemedAt?.toISOString(),
      "2026-12-20T12:00:00.000Z"
    );

    const session = await prisma.session.findUnique({
      where: { id: updatedVoucher!.sessionId! },
    });
    assert.equal(session?.userId, null);
    assert.equal(session?.routerId, router1Id);
    assert.equal(session?.planId, planId);
    assert.equal(session?.macAddress, "aa:bb:cc:dd:ee:01");
    assert.equal(session?.status, "ACTIVE");

    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:01"), {
      username: "AA:BB:CC:DD:EE:01",
      password: "",
      profile: `plan_${planId}`,
      disabled: false,
    });
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:01");
    assert.equal(active[0].ipAddress, "192.168.88.50");
  });

  test("redeems a voucher bound to a global plan using the voucher's explicit routerId", async () => {
    await seedVoucher({
      code: "GLB2",
      planId: globalPlanId,
      routerId: router2Id,
    });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "glb2",
        routerId: router2Id,
        macAddress: "aa:bb:cc:dd:ee:02",
        ipAddress: "192.168.88.51",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.plan.id, globalPlanId);
    assert.equal(body.data.endTime, "2026-12-27T12:00:00.000Z");
  });

  test("upgrades an active Free Trial session in-place and re-authenticates on Hotspot", async () => {
    const mac = "aa:bb:cc:dd:ee:03";
    const ip = "192.168.88.53";

    const trialRes = await fetch(`${baseUrl}/trial/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: router1Id,
        macAddress: mac,
        ipAddress: ip,
      }),
    });
    assert.equal(trialRes.status, 201);
    const trialBody = (await trialRes.json()) as any;
    const trialSessionId = trialBody.data.session.id;
    const trialSessionToken = trialBody.data.session.sessionToken;

    await seedVoucher({ code: "UPG4", planId, routerId: router1Id });

    const redeemRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "UPG4",
        routerId: router1Id,
        macAddress: mac,
        ipAddress: ip,
      }),
    });

    assert.equal(redeemRes.status, 200);
    const redeemBody = (await redeemRes.json()) as any;
    assert.equal(redeemBody.success, true);
    assert.equal(redeemBody.data.sessionToken, trialSessionToken);
    assert.equal(redeemBody.data.plan.id, planId);
    assert.equal(redeemBody.data.voucherCode, "UPG4");
    assert.equal(redeemBody.data.transferred, false);

    const upgraded = await prisma.session.findUnique({
      where: { id: trialSessionId },
    });
    assert.equal(upgraded?.isTrial, false);
    assert.equal(upgraded?.wasTrial, true);
    assert.equal(upgraded?.planId, planId);
    assert.equal(upgraded?.userId, null);
    assert.equal(upgraded?.status, "ACTIVE");

    const hotspotUser = fakeHotspot.users.get("AA:BB:CC:DD:EE:03");
    assert.equal(hotspotUser?.profile, `plan_${planId}`);
    assert.equal(
      fakeHotspot.profiles.get(`plan_${planId}`)?.rateLimit,
      "10M/10M"
    );
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:03");
    assert.equal(active[0].ipAddress, ip);
  });

  test("rejects unknown voucher code with 404", async () => {
    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "ZZZZ",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:04",
      }),
    });

    assert.equal(res.status, 404);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_NOT_FOUND");
  });

  test("rejects voucher belonging to a different router with 400", async () => {
    await seedVoucher({
      code: "RTR2",
      routerId: router2Id,
      planId: globalPlanId,
    });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "RTR2",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:05",
      }),
    });

    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_ROUTER_MISMATCH");
  });

  test("rejects expired unredeemed voucher with 400", async () => {
    await seedVoucher({
      code: "EXP2",
      expiresAt: new Date("2026-12-20T11:59:59.000Z"),
    });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "EXP2",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:06",
      }),
    });

    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_EXPIRED");
  });

  test("rejects already-redeemed voucher with 409", async () => {
    await seedVoucher({ code: "USD2", status: "REDEEMED" });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "USD2",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:07",
      }),
    });

    assert.equal(res.status, 409);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_ALREADY_REDEEMED");
  });

  test("rejects new voucher redemption with 503 when operator is in Soft Lock", async () => {
    await prisma.operator.update({
      where: { id: operatorId },
      data: {
        billingExempt: false,
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-11-01T00:00:00.000Z"),
        subscriptionExpiresAt: new Date("2026-11-15T00:00:00.000Z"),
        graceEndsAt: new Date("2026-11-20T00:00:00.000Z"),
      },
    });
    await seedVoucher({ code: "LCK2" });

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "LCK2",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:08",
      }),
    });

    assert.equal(res.status, 503);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "SERVICE_UNAVAILABLE");
  });

  test("enforces 10 attempts per minute rate limit per IP/device and resets after 60s", async () => {
    const rateLimitMac = "aa:bb:cc:dd:ee:99";

    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await fetch(`${baseUrl}/vouchers/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "NOPE",
          routerId: router1Id,
          macAddress: rateLimitMac,
        }),
      });
      assert.equal(res.status, 404);
    }

    const blockedRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "NOPE",
        routerId: router1Id,
        macAddress: rateLimitMac,
      }),
    });
    assert.equal(blockedRes.status, 429);
    const blockedBody = (await blockedRes.json()) as any;
    assert.equal(blockedBody.success, false);
    assert.equal(blockedBody.code, "RATE_LIMITED");

    now = new Date(now.getTime() + 61 * 1000);
    await seedVoucher({ code: "RST2" });

    const afterWindowRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "RST2",
        routerId: router1Id,
        macAddress: rateLimitMac,
      }),
    });
    assert.equal(afterWindowRes.status, 200);
  });

  test("enforces 10 attempts per minute rate limit on client IP even when macAddress is rotated on every request", async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const hex = attempt.toString(16).padStart(2, "0");
      const res = await fetch(`${baseUrl}/vouchers/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "NOPE",
          routerId: router1Id,
          macAddress: `aa:bb:cc:dd:ee:${hex}`,
        }),
      });
      assert.equal(res.status, 404);
    }

    const blockedRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "NOPE",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:ff",
      }),
    });
    assert.equal(blockedRes.status, 429);
    const blockedBody = (await blockedRes.json()) as any;
    assert.equal(blockedBody.success, false);
    assert.equal(blockedBody.code, "RATE_LIMITED");
  });

  test("transfers an ACTIVE redeemed voucher to a second device, evicting the previous MAC binding and preserving endTime", async () => {
    const voucher = await seedVoucher({ code: "HND1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "HND1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:10",
        ipAddress: "192.168.88.10",
      }),
    });
    assert.equal(firstRes.status, 200);
    const firstBody = (await firstRes.json()) as any;
    const originalToken = firstBody.data.sessionToken;
    const originalStart = firstBody.data.startTime;
    const originalEnd = firstBody.data.endTime;

    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:10"), true);

    now = new Date("2026-12-20T14:00:00.000Z");

    const secondRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "hnd1",
        routerId: router1Id,
        macAddress: "AA-BB-CC-DD-EE-20",
        ipAddress: "192.168.88.20",
      }),
    });

    assert.equal(secondRes.status, 200);
    const secondBody = (await secondRes.json()) as any;
    assert.equal(secondBody.success, true);
    assert.equal(secondBody.data.transferred, true);
    assert.equal(secondBody.data.voucherCode, "HND1");
    assert.equal(secondBody.data.sessionToken, originalToken);
    assert.equal(secondBody.data.startTime, originalStart);
    assert.equal(secondBody.data.endTime, originalEnd);

    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:10"), false);
    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:20"), {
      username: "AA:BB:CC:DD:EE:20",
      password: "",
      profile: `plan_${planId}`,
      disabled: false,
    });
    assert.equal(
      fakeHotspot.profiles.get(`plan_${planId}`)?.sessionTimeout,
      "79200s"
    );

    const activeUsers = await fakeHotspot.getActiveUsers();
    assert.equal(activeUsers.length, 1);
    assert.equal(activeUsers[0].username, "AA:BB:CC:DD:EE:20");
    assert.equal(activeUsers[0].ipAddress, "192.168.88.20");

    const updatedVoucher = await prisma.voucher.findUnique({
      where: { id: voucher.id },
    });
    const session = await prisma.session.findUnique({
      where: { id: updatedVoucher!.sessionId! },
    });
    assert.equal(session?.macAddress, "aa:bb:cc:dd:ee:20");
    assert.equal(session?.ipAddress, "192.168.88.20");
    assert.equal(session?.startTime.toISOString(), originalStart);
    assert.equal(session?.endTime?.toISOString(), originalEnd);
  });

  test("resumes an ACTIVE redeemed voucher cleanly on the same MAC without resetting endTime", async () => {
    await seedVoucher({ code: "RSM1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "RSM1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:31",
        ipAddress: "192.168.88.31",
      }),
    });
    assert.equal(firstRes.status, 200);
    const firstBody = (await firstRes.json()) as any;

    now = new Date("2026-12-20T15:00:00.000Z");

    const secondRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "RSM1",
        routerId: router1Id,
        macAddress: "AA:BB:CC:DD:EE:31",
        ipAddress: "192.168.88.39",
      }),
    });
    assert.equal(secondRes.status, 200);
    const secondBody = (await secondRes.json()) as any;
    assert.equal(secondBody.success, true);
    assert.equal(secondBody.data.transferred, false);
    assert.equal(secondBody.data.sessionToken, firstBody.data.sessionToken);
    assert.equal(secondBody.data.endTime, firstBody.data.endTime);
    assert.equal(
      fakeHotspot.profiles.get(`plan_${planId}`)?.sessionTimeout,
      "75600s"
    );

    const activeUsers = await fakeHotspot.getActiveUsers();
    assert.equal(activeUsers.length, 1);
    assert.equal(activeUsers[0].username, "AA:BB:CC:DD:EE:31");
    assert.equal(activeUsers[0].ipAddress, "192.168.88.39");
  });

  test("rejects re-entry of a redeemed voucher once its linked session has expired", async () => {
    await seedVoucher({ code: "SXP1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "SXP1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:41",
        ipAddress: "192.168.88.41",
      }),
    });
    assert.equal(firstRes.status, 200);

    now = new Date("2026-12-21T12:00:01.000Z");

    const expiredRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "SXP1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:42",
        ipAddress: "192.168.88.42",
      }),
    });
    assert.equal(expiredRes.status, 410);
    const body = (await expiredRes.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_SESSION_EXPIRED");
    assert.match(body.error, /expired/i);
  });

  test("rejects re-entry of a redeemed voucher whose linked session was terminated by admin", async () => {
    const voucher = await seedVoucher({ code: "TRM1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "TRM1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:51",
        ipAddress: "192.168.88.51",
      }),
    });
    assert.equal(firstRes.status, 200);

    const updatedVoucher = await prisma.voucher.findUnique({
      where: { id: voucher.id },
    });
    await sessionService.terminateSession(
      updatedVoucher!.sessionId!,
      operatorId
    );

    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:51"), false);
    assert.equal((await fakeHotspot.getActiveUsers()).length, 0);

    const retryRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "TRM1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:52",
        ipAddress: "192.168.88.52",
      }),
    });
    assert.equal(retryRes.status, 410);
    const body = (await retryRes.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.code, "VOUCHER_SESSION_TERMINATED");
    assert.match(body.error, /terminated/i);
  });

  test("permits active voucher handover even when operator enters Soft Lock", async () => {
    await seedVoucher({ code: "SLH1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "SLH1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:61",
        ipAddress: "192.168.88.61",
      }),
    });
    assert.equal(firstRes.status, 200);

    await prisma.operator.update({
      where: { id: operatorId },
      data: {
        billingExempt: false,
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-11-01T00:00:00.000Z"),
        subscriptionExpiresAt: new Date("2026-11-15T00:00:00.000Z"),
        graceEndsAt: new Date("2026-11-20T00:00:00.000Z"),
      },
    });

    const handoverRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "SLH1",
        routerId: router1Id,
        macAddress: "aa:bb:cc:dd:ee:62",
        ipAddress: "192.168.88.62",
      }),
    });
    assert.equal(handoverRes.status, 200);
    const body = (await handoverRes.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.transferred, true);
  });

  test("serializes concurrent redemptions of the same UNUSED voucher into a single active session and single hotspot user", async () => {
    await seedVoucher({ code: "CNC1" });

    const origProvision = fakeHotspot.provisionHotspotSession.bind(fakeHotspot);
    (fakeHotspot as any).provisionHotspotSession = async (input: any) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return origProvision(input);
    };

    try {
      const [resA, resB] = await Promise.all([
        fetch(`${baseUrl}/vouchers/redeem`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: "CNC1",
            routerId: router1Id,
            macAddress: "AA:BB:CC:DD:EE:01",
            ipAddress: "10.0.0.11",
            slug: operatorSlug,
          }),
        }),
        fetch(`${baseUrl}/vouchers/redeem`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: "CNC1",
            routerId: router1Id,
            macAddress: "AA:BB:CC:DD:EE:02",
            ipAddress: "10.0.0.12",
            slug: operatorSlug,
          }),
        }),
      ]);

      assert.equal(resA.status, 200);
      assert.equal(resB.status, 200);
      const bodyA = (await resA.json()) as any;
      const bodyB = (await resB.json()) as any;
      assert.equal(bodyA.data.sessionToken, bodyB.data.sessionToken);
      assert.notEqual(bodyA.data.transferred, bodyB.data.transferred);

      const activeSessions = await prisma.session.findMany({
        where: { operatorId, status: "ACTIVE" },
      });
      assert.equal(activeSessions.length, 1);
      assert.equal(fakeHotspot.users.size, 1);
      assert.equal((await fakeHotspot.getActiveUsers()).length, 1);
    } finally {
      (fakeHotspot as any).provisionHotspotSession = origProvision;
    }
  });

  test("creates a fresh voucher session on Router 2 instead of upgrading an active Free Trial on Router 1", async () => {
    const mac = "AA:BB:CC:DD:EE:73";
    const trialRes = await fetch(`${baseUrl}/trial/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: router1Id,
        macAddress: mac,
        ipAddress: "10.0.0.31",
      }),
    });
    assert.equal(trialRes.status, 201);
    assert.equal(fakeHotspot.users.has(mac), true);
    assert.equal(fakeHotspot2.users.has(mac), false);

    await seedVoucher({
      code: "XRT2",
      planId: globalPlanId,
      routerId: router2Id,
    });

    const redeemRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "XRT2",
        routerId: router2Id,
        macAddress: mac,
        ipAddress: "10.0.2.31",
        slug: operatorSlug,
      }),
    });
    assert.equal(redeemRes.status, 200);
    assert.equal(fakeHotspot2.users.has(mac), true);

    const activeSessions = await prisma.session.findMany({
      where: { operatorId, status: "ACTIVE" },
    });
    assert.equal(activeSessions.length, 2);
    assert.ok(
      activeSessions.some((s) => s.routerId === router2Id && !s.isTrial)
    );
  });

  test("rejects handover without macAddress when the active voucher session is MAC-bound", async () => {
    await seedVoucher({ code: "MAC1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "MAC1",
        routerId: router1Id,
        macAddress: "AA:BB:CC:DD:EE:81",
        ipAddress: "10.0.0.10",
        slug: operatorSlug,
      }),
    });
    assert.equal(firstRes.status, 200);

    const secondRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "MAC1",
        routerId: router1Id,
        ipAddress: "10.0.0.20",
        slug: operatorSlug,
      }),
    });
    assert.equal(secondRes.status, 400);
    const body2 = (await secondRes.json()) as any;
    assert.equal(body2.success, false);
    assert.match(body2.error, /macAddress/i);

    const session = await prisma.session.findFirst({ where: { operatorId } });
    assert.equal(session?.macAddress, "aa:bb:cc:dd:ee:81");
    assert.equal(session?.ipAddress, "10.0.0.10");
    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:81"), true);
  });

  test("leaves voucher UNUSED and creates zero orphaned ACTIVE sessions when Hotspot provisioning fails", async () => {
    await seedVoucher({ code: "ERR5" });
    fakeHotspot.setOperationError(
      "provisionHotspotSession",
      new Error("Router unreachable")
    );

    const res = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "ERR5",
        routerId: router1Id,
        macAddress: "AA:BB:CC:DD:EE:85",
        ipAddress: "10.0.0.50",
        slug: operatorSlug,
      }),
    });
    assert.equal(res.status, 500);

    const voucherAfter = await prisma.voucher.findUnique({
      where: { operatorId_code: { operatorId, code: "ERR5" } },
    });
    assert.equal(voucherAfter?.status, "UNUSED");
    assert.equal(voucherAfter?.sessionId, null);

    const activeSessions = await prisma.session.findMany({
      where: { operatorId, status: "ACTIVE" },
    });
    assert.equal(activeSessions.length, 0);
  });

  test("leaves session macAddress and ipAddress unchanged in PostgreSQL when voucher handover transfer fails", async () => {
    const voucher = await seedVoucher({ code: "HFL1" });

    const firstRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "HFL1",
        routerId: router1Id,
        macAddress: "AA:BB:CC:DD:EE:91",
        ipAddress: "192.168.88.91",
        slug: operatorSlug,
      }),
    });
    assert.equal(firstRes.status, 200);

    fakeHotspot.setOperationError(
      "transferHotspotSession",
      new Error("WireGuard tunnel unreachable")
    );

    const handoverRes = await fetch(`${baseUrl}/vouchers/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "HFL1",
        routerId: router1Id,
        macAddress: "AA:BB:CC:DD:EE:92",
        ipAddress: "192.168.88.92",
        slug: operatorSlug,
      }),
    });
    assert.equal(handoverRes.status, 500);

    const updatedVoucher = await prisma.voucher.findUnique({
      where: { id: voucher.id },
    });
    const session = await prisma.session.findUnique({
      where: { id: updatedVoucher!.sessionId! },
    });
    assert.equal(session?.macAddress, "aa:bb:cc:dd:ee:91");
    assert.equal(session?.ipAddress, "192.168.88.91");
    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:91"), true);
    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:92"), false);
  });
});
