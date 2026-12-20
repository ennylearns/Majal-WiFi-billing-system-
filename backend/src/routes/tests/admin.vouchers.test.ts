import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import jwt from "jsonwebtoken";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { createAdminRouter } from "../admin";
import { VoucherService } from "../../services/voucherService";
import { FakeHotspot } from "../../services/hotspotClient";
import { SessionService } from "../../services/sessionService";

const UNAMBIGUOUS_ALPHABET = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

describe("Admin Vouchers API - Integration Tests", () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let adminBaseUrl: string;
  let fakeHotspot: FakeHotspot;
  let now: Date;
  let operatorAId: string;
  let operatorAToken: string;
  let operatorBId: string;
  let operatorBToken: string;
  let routerA1Id: string;
  let routerA2Id: string;
  let routerB1Id: string;
  let scopedPlanAId: string;
  let globalPlanAId: string;
  let planBId: string;
  const originalEnv = { ...process.env };
  const JWT_SECRET = "test_jwt_secret_for_voucher_tests";

  before(async () => {
    process.env.NODE_ENV = "development";
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    now = new Date("2026-12-20T12:00:00.000Z");

    const sessionService = new SessionService(prisma, () => fakeHotspot);
    const voucherService = new VoucherService(prisma, {
      now: () => now,
    });

    const app = express();
    app.use(express.json());
    app.use(
      "/api/admin",
      createAdminRouter({
        prisma,
        sessionService,
        voucherService,
      })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;
  });

  beforeEach(async () => {
    prisma._reset();
    fakeHotspot.reset();
    now = new Date("2026-12-20T12:00:00.000Z");

    const opA = await prisma.operator.create({
      data: {
        name: "Alpha WiFi",
        slug: "alpha-wifi",
        billingExempt: true,
      },
    });
    operatorAId = opA.id;

    const opB = await prisma.operator.create({
      data: {
        name: "Beta WiFi",
        slug: "beta-wifi",
        billingExempt: true,
      },
    });
    operatorBId = opB.id;

    const adminA = await prisma.user.create({
      data: {
        operatorId: operatorAId,
        phone: "+2348000000001",
        role: "OPERATOR",
        isActive: true,
      },
    });
    operatorAToken = jwt.sign(
      { userId: adminA.id, role: "OPERATOR", operatorId: operatorAId },
      JWT_SECRET
    );

    const adminB = await prisma.user.create({
      data: {
        operatorId: operatorBId,
        phone: "+2348000000002",
        role: "OPERATOR",
        isActive: true,
      },
    });
    operatorBToken = jwt.sign(
      { userId: adminB.id, role: "OPERATOR", operatorId: operatorBId },
      JWT_SECRET
    );

    const routerA1 = await prisma.router.create({
      data: {
        operatorId: operatorAId,
        name: "Alpha Lobby",
        location: "Main Hall",
        host: "10.250.0.2",
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    routerA1Id = routerA1.id;

    const routerA2 = await prisma.router.create({
      data: {
        operatorId: operatorAId,
        name: "Alpha Rooftop",
        location: "Floor 3",
        host: "10.250.0.3",
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    routerA2Id = routerA2.id;

    const routerB1 = await prisma.router.create({
      data: {
        operatorId: operatorBId,
        name: "Beta Cafe",
        location: "West Wing",
        host: "10.250.0.4",
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    routerB1Id = routerB1.id;

    const scopedPlanA = await prisma.plan.create({
      data: {
        operatorId: operatorAId,
        routerId: routerA1Id,
        name: "24h Pass",
        price: 500,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
      },
    });
    scopedPlanAId = scopedPlanA.id;

    const globalPlanA = await prisma.plan.create({
      data: {
        operatorId: operatorAId,
        routerId: null,
        name: "Global Weekly",
        price: 2000,
        duration: 168,
        dataLimit: "Unlimited",
        speedLimit: "15Mbps",
        isActive: true,
      },
    });
    globalPlanAId = globalPlanA.id;

    const planB = await prisma.plan.create({
      data: {
        operatorId: operatorBId,
        routerId: routerB1Id,
        name: "Beta Hourly",
        price: 200,
        duration: 1,
        dataLimit: "2GB",
        speedLimit: "5Mbps",
        isActive: true,
      },
    });
    planBId = planB.id;
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test("POST /api/admin/vouchers/batches generates unique 4-char unambiguous codes, inherits plan router, and does not write to hotspot", async () => {
    const res = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 25,
      }),
    });

    assert.equal(res.status, 201);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.batch.planId, scopedPlanAId);
    assert.equal(body.data.batch.routerId, routerA1Id);
    assert.equal(body.data.batch.quantity, 25);
    assert.equal(body.data.vouchers.length, 25);

    const codes = new Set<string>();
    for (const voucher of body.data.vouchers) {
      assert.match(voucher.code, UNAMBIGUOUS_ALPHABET);
      assert.equal(voucher.status, "UNUSED");
      assert.equal(voucher.effectiveStatus, "UNUSED");
      assert.equal(voucher.routerId, routerA1Id);
      assert.equal(voucher.planId, scopedPlanAId);
      codes.add(voucher.code);
    }
    assert.equal(codes.size, 25);
    assert.equal(fakeHotspot.users.size, 0);
    assert.equal(fakeHotspot.activeSessions.size, 0);
  });

  test("POST /api/admin/vouchers/batches enforces router rules for scoped vs global plans and rejects invalid quantities or cross-tenant targets", async () => {
    const wrongRouterRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        routerId: routerA2Id,
        quantity: 5,
      }),
    });
    assert.equal(wrongRouterRes.status, 400);

    const missingRouterForGlobalRes = await fetch(
      `${adminBaseUrl}/vouchers/batches`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${operatorAToken}`,
        },
        body: JSON.stringify({
          planId: globalPlanAId,
          quantity: 5,
        }),
      }
    );
    assert.equal(missingRouterForGlobalRes.status, 400);

    const validGlobalRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: globalPlanAId,
        routerId: routerA2Id,
        quantity: 3,
      }),
    });
    assert.equal(validGlobalRes.status, 201);
    const validGlobalBody = (await validGlobalRes.json()) as any;
    assert.equal(validGlobalBody.data.batch.routerId, routerA2Id);

    const tooManyRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 1001,
      }),
    });
    assert.equal(tooManyRes.status, 400);

    const zeroQtyRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 0,
      }),
    });
    assert.equal(zeroQtyRes.status, 400);

    const crossTenantPlanRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: planBId,
        routerId: routerB1Id,
        quantity: 5,
      }),
    });
    assert.equal(crossTenantPlanRes.status, 404);

    const crossTenantRouterRes = await fetch(
      `${adminBaseUrl}/vouchers/batches`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${operatorAToken}`,
        },
        body: JSON.stringify({
          planId: globalPlanAId,
          routerId: routerB1Id,
          quantity: 5,
        }),
      }
    );
    assert.equal(crossTenantRouterRes.status, 404);
  });

  test("GET /api/admin/vouchers and GET /api/admin/vouchers/batches isolate tenants and derive EXPIRED status when expiresAt <= now", async () => {
    const expiresAt = "2026-12-20T13:00:00.000Z";
    const createARes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 4,
        expiresAt,
      }),
    });
    assert.equal(createARes.status, 201);

    const createBRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorBToken}`,
      },
      body: JSON.stringify({
        planId: planBId,
        quantity: 2,
      }),
    });
    assert.equal(createBRes.status, 201);

    const listABeforeRes = await fetch(`${adminBaseUrl}/vouchers`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(listABeforeRes.status, 200);
    const listABefore = (await listABeforeRes.json()) as any;
    assert.equal(listABefore.data.vouchers.length, 4);
    assert.ok(
      listABefore.data.vouchers.every(
        (v: any) => v.effectiveStatus === "UNUSED"
      )
    );

    now = new Date("2026-12-20T13:00:00.000Z");

    const listAAfterRes = await fetch(`${adminBaseUrl}/vouchers`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(listAAfterRes.status, 200);
    const listAAfter = (await listAAfterRes.json()) as any;
    assert.equal(listAAfter.data.vouchers.length, 4);
    assert.ok(
      listAAfter.data.vouchers.every(
        (v: any) => v.status === "UNUSED" && v.effectiveStatus === "EXPIRED"
      )
    );

    const batchesARes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(batchesARes.status, 200);
    const batchesA = (await batchesARes.json()) as any;
    assert.equal(batchesA.data.length, 1);
    assert.equal(batchesA.data[0].totalCount, 4);
    assert.equal(batchesA.data[0].unusedCount, 0);
    assert.equal(batchesA.data[0].expiredCount, 4);
    assert.equal(batchesA.data[0].redeemedCount, 0);

    const listBRes = await fetch(`${adminBaseUrl}/vouchers`, {
      headers: { Authorization: `Bearer ${operatorBToken}` },
    });
    assert.equal(listBRes.status, 200);
    const listB = (await listBRes.json()) as any;
    assert.equal(listB.data.vouchers.length, 2);
  });

  test("POST /api/admin/vouchers/batches returns 402 when operator is in Soft Lock", async () => {
    await prisma.operator.update({
      where: { id: operatorAId },
      data: {
        billingExempt: false,
        subscriptionStatus: "SOFT_LOCKED",
      },
    });

    const res = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 5,
      }),
    });

    assert.equal(res.status, 402);
    const body = (await res.json()) as any;
    assert.equal(body.code, "SUBSCRIPTION_LOCKED");
  });

  test("POST /api/admin/vouchers/batches retries on code collisions and rejects past expiresAt", async () => {
    const pastRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 2,
        expiresAt: "2026-12-20T11:59:59.000Z",
      }),
    });
    assert.equal(pastRes.status, 400);

    const scriptedCodes = ["AB23", "AB23", "CD45", "EF67"];
    let cursor = 0;
    const deterministicService = new VoucherService(prisma, {
      now: () => now,
      generateCode: () => scriptedCodes[cursor++] ?? "GH89",
    });

    const first = await deterministicService.generateBatch(operatorAId, {
      planId: scopedPlanAId,
      quantity: 1,
    });
    assert.equal(first.vouchers[0].code, "AB23");

    const second = await deterministicService.generateBatch(operatorAId, {
      planId: scopedPlanAId,
      quantity: 2,
    });
    assert.deepEqual(
      second.vouchers.map((v) => v.code).sort(),
      ["CD45", "EF67"]
    );
  });
});
