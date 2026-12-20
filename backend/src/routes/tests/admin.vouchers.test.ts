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
  let voucherService: VoucherService;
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
    voucherService = new VoucherService(prisma, {
      now: () => now,
      sessionService,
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
    assert.deepEqual(second.vouchers.map((v) => v.code).sort(), [
      "CD45",
      "EF67",
    ]);
  });

  test("GET /api/admin/vouchers returns accurate KPIs and stockByPlan without synthetic Payment rows", async () => {
    const batch1Res = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: scopedPlanAId,
        quantity: 4,
      }),
    });
    assert.equal(batch1Res.status, 201);
    const batch1Body = (await batch1Res.json()) as any;
    const batch1Vouchers = batch1Body.data.vouchers;

    await prisma.voucher.update({
      where: { id: batch1Vouchers[0].id },
      data: { status: "REDEEMED", redeemedAt: now },
    });

    const batch2Res = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({
        planId: globalPlanAId,
        routerId: routerA2Id,
        quantity: 2,
        expiresAt: "2026-12-20T12:30:00.000Z",
      }),
    });
    assert.equal(batch2Res.status, 201);
    const batch2Body = (await batch2Res.json()) as any;
    await prisma.voucher.update({
      where: { id: batch2Body.data.vouchers[0].id },
      data: { status: "REDEEMED", redeemedAt: now },
    });

    const otherTenantRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorBToken}`,
      },
      body: JSON.stringify({
        planId: planBId,
        quantity: 5,
      }),
    });
    assert.equal(otherTenantRes.status, 201);

    now = new Date("2026-12-20T13:00:00.000Z");

    const res = await fetch(`${adminBaseUrl}/vouchers`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;

    assert.deepEqual(body.data.summary, {
      totalGenerated: 6,
      totalBatches: 2,
      unusedCount: 3,
      unusedValue: 1500,
      redeemedCount: 2,
      redeemedPercentage: 33.3,
      soldValue: 2500,
    });

    assert.equal(body.data.stockByPlan.length, 2);
    const scopedStock = body.data.stockByPlan.find(
      (item: any) => item.planId === scopedPlanAId
    );
    const globalStock = body.data.stockByPlan.find(
      (item: any) => item.planId === globalPlanAId
    );
    assert.deepEqual(scopedStock, {
      planId: scopedPlanAId,
      planName: "24h Pass",
      planPrice: 500,
      total: 4,
      unused: 3,
      redeemed: 1,
      expired: 0,
    });
    assert.deepEqual(globalStock, {
      planId: globalPlanAId,
      planName: "Global Weekly",
      planPrice: 2000,
      total: 2,
      unused: 0,
      redeemed: 1,
      expired: 1,
    });

    const paymentCount = await prisma.payment.count({
      where: { operatorId: operatorAId },
    });
    assert.equal(paymentCount, 0);
  });

  test("GET /api/admin/vouchers filters by status (including USED), planId, batchId, case-insensitive search, and sorts by newest/oldest/code_asc", async () => {
    const batch1 = await prisma.voucherBatch.create({
      data: {
        operatorId: operatorAId,
        planId: scopedPlanAId,
        routerId: routerA1Id,
        quantity: 2,
        createdAt: new Date("2026-12-20T09:00:00.000Z"),
      },
    });
    const batch2 = await prisma.voucherBatch.create({
      data: {
        operatorId: operatorAId,
        planId: globalPlanAId,
        routerId: routerA2Id,
        quantity: 2,
        createdAt: new Date("2026-12-20T11:00:00.000Z"),
      },
    });

    await prisma.voucher.create({
      data: {
        operatorId: operatorAId,
        batchId: batch1.id,
        planId: scopedPlanAId,
        routerId: routerA1Id,
        code: "ZZ99",
        status: "UNUSED",
        createdAt: new Date("2026-12-20T09:00:00.000Z"),
      },
    });
    await prisma.voucher.create({
      data: {
        operatorId: operatorAId,
        batchId: batch1.id,
        planId: scopedPlanAId,
        routerId: routerA1Id,
        code: "AA22",
        status: "REDEEMED",
        redeemedAt: new Date("2026-12-20T09:30:00.000Z"),
        createdAt: new Date("2026-12-20T09:05:00.000Z"),
      },
    });
    await prisma.voucher.create({
      data: {
        operatorId: operatorAId,
        batchId: batch2.id,
        planId: globalPlanAId,
        routerId: routerA2Id,
        code: "MM55",
        status: "UNUSED",
        expiresAt: new Date("2026-12-20T11:30:00.000Z"),
        createdAt: new Date("2026-12-20T11:00:00.000Z"),
      },
    });
    await prisma.voucher.create({
      data: {
        operatorId: operatorAId,
        batchId: batch2.id,
        planId: globalPlanAId,
        routerId: routerA2Id,
        code: "BB33",
        status: "UNUSED",
        createdAt: new Date("2026-12-20T11:10:00.000Z"),
      },
    });

    const usedRes = await fetch(`${adminBaseUrl}/vouchers?status=USED`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(usedRes.status, 200);
    const usedBody = (await usedRes.json()) as any;
    assert.deepEqual(
      usedBody.data.vouchers.map((v: any) => v.code),
      ["AA22"]
    );
    assert.equal(usedBody.data.summary.totalGenerated, 4);

    const expiredRes = await fetch(`${adminBaseUrl}/vouchers?status=EXPIRED`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const expiredBody = (await expiredRes.json()) as any;
    assert.deepEqual(
      expiredBody.data.vouchers.map((v: any) => v.code),
      ["MM55"]
    );

    const unusedPlanRes = await fetch(
      `${adminBaseUrl}/vouchers?status=UNUSED&planId=${globalPlanAId}`,
      { headers: { Authorization: `Bearer ${operatorAToken}` } }
    );
    const unusedPlanBody = (await unusedPlanRes.json()) as any;
    assert.deepEqual(
      unusedPlanBody.data.vouchers.map((v: any) => v.code),
      ["BB33"]
    );

    const batchRes = await fetch(
      `${adminBaseUrl}/vouchers?batchId=${batch1.id}&sort=code_asc`,
      { headers: { Authorization: `Bearer ${operatorAToken}` } }
    );
    const batchBody = (await batchRes.json()) as any;
    assert.deepEqual(
      batchBody.data.vouchers.map((v: any) => v.code),
      ["AA22", "ZZ99"]
    );

    const searchRes = await fetch(`${adminBaseUrl}/vouchers?search=m5`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const searchBody = (await searchRes.json()) as any;
    assert.deepEqual(
      searchBody.data.vouchers.map((v: any) => v.code),
      ["MM55"]
    );

    const oldestRes = await fetch(`${adminBaseUrl}/vouchers?sort=oldest`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const oldestBody = (await oldestRes.json()) as any;
    assert.deepEqual(
      oldestBody.data.vouchers.map((v: any) => v.code),
      ["ZZ99", "AA22", "MM55", "BB33"]
    );

    const newestRes = await fetch(`${adminBaseUrl}/vouchers?sort=newest`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const newestBody = (await newestRes.json()) as any;
    assert.deepEqual(
      newestBody.data.vouchers.map((v: any) => v.code),
      ["BB33", "MM55", "AA22", "ZZ99"]
    );
  });

  test("DELETE /api/admin/vouchers/:id hard-deletes unused voucher, cleans up empty batch, refuses REDEEMED and cross-tenant", async () => {
    const createARes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 2 }),
    });
    const batchABody = (await createARes.json()) as any;
    const [v1, v2] = batchABody.data.vouchers;

    const createSingleRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 1 }),
    });
    const singleBody = (await createSingleRes.json()) as any;
    const singleVoucher = singleBody.data.vouchers[0];

    const createBRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorBToken}`,
      },
      body: JSON.stringify({ planId: planBId, quantity: 1 }),
    });
    const batchBBody = (await createBRes.json()) as any;
    const voucherB = batchBBody.data.vouchers[0];

    await prisma.voucher.update({
      where: { id: v1.id },
      data: { status: "REDEEMED", redeemedAt: now },
    });

    const redeemedRes = await fetch(`${adminBaseUrl}/vouchers/${v1.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(redeemedRes.status, 409);

    const crossTenantRes = await fetch(
      `${adminBaseUrl}/vouchers/${voucherB.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(crossTenantRes.status, 404);

    const deleteUnusedRes = await fetch(`${adminBaseUrl}/vouchers/${v2.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    assert.equal(deleteUnusedRes.status, 200);
    const deleteUnusedBody = (await deleteUnusedRes.json()) as any;
    assert.equal(deleteUnusedBody.data.deletedCount, 1);
    assert.deepEqual(deleteUnusedBody.data.deletedBatchIds, []);

    const deleteLastRes = await fetch(
      `${adminBaseUrl}/vouchers/${singleVoucher.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(deleteLastRes.status, 200);
    const deleteLastBody = (await deleteLastRes.json()) as any;
    assert.equal(deleteLastBody.data.deletedCount, 1);
    assert.deepEqual(deleteLastBody.data.deletedBatchIds, [
      singleBody.data.batch.id,
    ]);

    const batchesRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const batchesBody = (await batchesRes.json()) as any;
    assert.equal(batchesBody.data.length, 1);
    assert.equal(batchesBody.data[0].id, batchABody.data.batch.id);
    assert.equal(batchesBody.data[0].totalCount, 1);
  });

  test("POST /api/admin/vouchers/bulk-delete deletes selected unused vouchers, cleans up empty batches, and atomically refuses REDEEMED or cross-tenant", async () => {
    const createARes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 3 }),
    });
    const batchABody = (await createARes.json()) as any;
    const [v1, v2, v3] = batchABody.data.vouchers;

    const createAllUnusedRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 2 }),
    });
    const allUnusedBody = (await createAllUnusedRes.json()) as any;
    const [u1, u2] = allUnusedBody.data.vouchers;

    const createBRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorBToken}`,
      },
      body: JSON.stringify({ planId: planBId, quantity: 1 }),
    });
    const voucherB = ((await createBRes.json()) as any).data.vouchers[0];

    await prisma.voucher.update({
      where: { id: v1.id },
      data: { status: "REDEEMED", redeemedAt: now },
    });

    const emptyIdsRes = await fetch(`${adminBaseUrl}/vouchers/bulk-delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ ids: [] }),
    });
    assert.equal(emptyIdsRes.status, 400);

    const mixedRedeemedRes = await fetch(
      `${adminBaseUrl}/vouchers/bulk-delete`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${operatorAToken}`,
        },
        body: JSON.stringify({ ids: [v1.id, v2.id] }),
      }
    );
    assert.equal(mixedRedeemedRes.status, 409);

    const crossTenantRes = await fetch(`${adminBaseUrl}/vouchers/bulk-delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ ids: [v2.id, voucherB.id] }),
    });
    assert.equal(crossTenantRes.status, 404);

    const validBulkRes = await fetch(`${adminBaseUrl}/vouchers/bulk-delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ ids: [v2.id, v3.id, u1.id, u2.id] }),
    });
    assert.equal(validBulkRes.status, 200);
    const validBulkBody = (await validBulkRes.json()) as any;
    assert.equal(validBulkBody.data.deletedCount, 4);
    assert.deepEqual(validBulkBody.data.deletedBatchIds, [
      allUnusedBody.data.batch.id,
    ]);

    const remainingRes = await fetch(`${adminBaseUrl}/vouchers`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const remainingBody = (await remainingRes.json()) as any;
    assert.deepEqual(
      remainingBody.data.vouchers.map((v: any) => v.id),
      [v1.id]
    );
  });

  test("DELETE /api/admin/vouchers/batches/:id/unused preserves REDEEMED vouchers, deletes empty batches, and enforces tenant isolation", async () => {
    const mixedBatchRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 3 }),
    });
    const mixedBatchBody = (await mixedBatchRes.json()) as any;
    const [m1] = mixedBatchBody.data.vouchers;
    await prisma.voucher.update({
      where: { id: m1.id },
      data: { status: "REDEEMED", redeemedAt: now },
    });

    const unusedOnlyBatchRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 2 }),
    });
    const unusedOnlyBatchBody = (await unusedOnlyBatchRes.json()) as any;

    const batchBRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorBToken}`,
      },
      body: JSON.stringify({ planId: planBId, quantity: 2 }),
    });
    const batchBId = ((await batchBRes.json()) as any).data.batch.id;

    const crossTenantRes = await fetch(
      `${adminBaseUrl}/vouchers/batches/${batchBId}/unused`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(crossTenantRes.status, 404);

    const clearMixedRes = await fetch(
      `${adminBaseUrl}/vouchers/batches/${mixedBatchBody.data.batch.id}/unused`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(clearMixedRes.status, 200);
    const clearMixedBody = (await clearMixedRes.json()) as any;
    assert.equal(clearMixedBody.data.deletedCount, 2);
    assert.equal(clearMixedBody.data.remainingCount, 1);
    assert.equal(clearMixedBody.data.batchDeleted, false);

    const clearAllUnusedRes = await fetch(
      `${adminBaseUrl}/vouchers/batches/${unusedOnlyBatchBody.data.batch.id}/unused`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(clearAllUnusedRes.status, 200);
    const clearAllUnusedBody = (await clearAllUnusedRes.json()) as any;
    assert.equal(clearAllUnusedBody.data.deletedCount, 2);
    assert.equal(clearAllUnusedBody.data.remainingCount, 0);
    assert.equal(clearAllUnusedBody.data.batchDeleted, true);

    const batchesRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      headers: { Authorization: `Bearer ${operatorAToken}` },
    });
    const batchesBody = (await batchesRes.json()) as any;
    assert.equal(batchesBody.data.length, 1);
    assert.equal(batchesBody.data[0].id, mixedBatchBody.data.batch.id);
    assert.equal(batchesBody.data[0].redeemedCount, 1);
    assert.equal(batchesBody.data[0].unusedCount, 0);
  });

  test("GET /api/admin/vouchers allows limit up to 1000 without truncating batches over 200 codes", async () => {
    const createRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 250 }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as any;
    const batchId = createdBody.data.batch.id;

    const listRes = await fetch(
      `${adminBaseUrl}/vouchers?batchId=${batchId}&status=UNUSED&limit=1000`,
      {
        headers: { Authorization: `Bearer ${operatorAToken}` },
      }
    );
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as any;
    assert.equal(listBody.data.vouchers.length, 250);
    assert.equal(listBody.data.pagination.limit, 1000);
    assert.equal(listBody.data.pagination.total, 250);
    assert.equal(listBody.data.pagination.pages, 1);
  });

  test("DELETE /api/admin/vouchers/:id rejects with 409 and preserves voucher when redeemed concurrently between read and delete", async () => {
    const createRes = await fetch(`${adminBaseUrl}/vouchers/batches`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${operatorAToken}`,
      },
      body: JSON.stringify({ planId: scopedPlanAId, quantity: 1 }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as any;
    const voucher = createdBody.data.vouchers[0];
    const batchId = createdBody.data.batch.id;

    const origFindMany = prisma.voucher.findMany.bind(prisma.voucher);
    let injected = false;
    (prisma.voucher as any).findMany = async (args: any) => {
      const result = await origFindMany(args);
      if (!injected && args?.where?.id?.in?.includes(voucher.id)) {
        injected = true;
        await voucherService.redeemVoucher({
          code: voucher.code,
          routerId: routerA1Id,
          macAddress: "AA:BB:CC:DD:EE:01",
          ipAddress: "10.0.0.11",
          slug: "alpha-wifi",
        });
      }
      return result;
    };

    try {
      const deleteRes = await fetch(`${adminBaseUrl}/vouchers/${voucher.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${operatorAToken}` },
      });
      assert.equal(deleteRes.status, 409);
      const deleteBody = (await deleteRes.json()) as any;
      assert.equal(deleteBody.code, "VOUCHER_REDEEMED_DELETE");

      const voucherAfter = await prisma.voucher.findUnique({
        where: { id: voucher.id },
      });
      assert.ok(voucherAfter);
      assert.equal(voucherAfter?.status, "REDEEMED");

      const batchAfter = await prisma.voucherBatch.findUnique({
        where: { id: batchId },
      });
      assert.ok(batchAfter);
    } finally {
      (prisma.voucher as any).findMany = origFindMany;
    }
  });
});
