import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createMockPrisma, MockPrismaClient } from "../../test-utils/mockPrisma";
import { SubscriptionService } from "../subscriptionService";
import { FakeLogoStorage } from "../logoStorage";
import {
  InvalidLogoError,
  OperatorNotFoundError,
  OperatorService,
  PlanNotFoundError,
  RouterNotFoundError,
} from "../operatorService";

describe("OperatorService", () => {
  let prisma: MockPrismaClient;
  let subscriptionService: SubscriptionService;
  let logoStorage: FakeLogoStorage;
  let operatorService: OperatorService;

  beforeEach(() => {
    prisma = createMockPrisma();
    subscriptionService = new SubscriptionService(prisma);
    logoStorage = new FakeLogoStorage();
    operatorService = new OperatorService(
      prisma,
      subscriptionService,
      logoStorage
    );
  });

  test("getOnboardingChecklist returns completed when unscoped", async () => {
    const result = await operatorService.getOnboardingChecklist(undefined);
    assert.deepEqual(result, {
      gatewayConfigured: true,
      routerProvisioned: true,
      planCreated: true,
      completed: true,
    });
  });

  test("getOnboardingChecklist computes scoped checklist flags and operatorSlug", async () => {
    const opA = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });
    const opB = await prisma.operator.create({
      data: { name: "Beta WiFi", slug: "beta-wifi" },
    });

    await prisma.operator.update({
      where: { id: opB.id },
      data: {
        activePaymentProvider: "PAYSTACK",
        encryptedPaymentConfig: "enc_b",
      },
    });
    const routerB = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: "B Router",
        location: "Lagos",
        host: "10.250.0.2",
        username: "majal",
        password: "pw",
        isActive: true,
        configuredAt: new Date(),
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opB.id,
        routerId: routerB.id,
        name: "B Plan",
        price: 500,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
      },
    });

    assert.deepEqual(await operatorService.getOnboardingChecklist(opA.id), {
      gatewayConfigured: false,
      routerProvisioned: false,
      planCreated: false,
      completed: false,
      operatorSlug: "alpha-wifi",
    });

    await prisma.operator.update({
      where: { id: opA.id },
      data: {
        activePaymentProvider: "PAYSTACK",
        encryptedPaymentConfig: "enc_a",
      },
    });
    await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "A Router Unprovisioned",
        location: "Abuja",
        host: "10.250.0.3",
        username: "majal",
        password: "pw",
        isActive: true,
        configuredAt: null,
      },
    });

    assert.deepEqual(await operatorService.getOnboardingChecklist(opA.id), {
      gatewayConfigured: true,
      routerProvisioned: false,
      planCreated: false,
      completed: false,
      operatorSlug: "alpha-wifi",
    });

    const routerA = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "A Router Provisioned",
        location: "Abuja",
        host: "10.250.0.4",
        username: "majal",
        password: "pw",
        isActive: true,
        configuredAt: new Date(),
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opA.id,
        routerId: routerA.id,
        name: "A Plan",
        price: 1000,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "20Mbps",
        isActive: true,
      },
    });

    assert.deepEqual(await operatorService.getOnboardingChecklist(opA.id), {
      gatewayConfigured: true,
      routerProvisioned: true,
      planCreated: true,
      completed: true,
      operatorSlug: "alpha-wifi",
    });
  });

  test("getDashboardStats aggregates customer, revenue, and session counts scoped by operatorId", async () => {
    const opA = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });
    const opB = await prisma.operator.create({
      data: { name: "Beta WiFi", slug: "beta-wifi" },
    });

    const userA1 = await prisma.user.create({
      data: {
        operatorId: opA.id,
        phone: "+2348000000011",
        role: "CUSTOMER",
        isActive: true,
      },
    });
    await prisma.user.create({
      data: {
        operatorId: opA.id,
        phone: "+2348000000012",
        role: "CUSTOMER",
        isActive: false,
      },
    });
    await prisma.user.create({
      data: {
        operatorId: opA.id,
        phone: "+2348000000013",
        role: "OPERATOR",
        isActive: true,
      },
    });
    const userB1 = await prisma.user.create({
      data: {
        operatorId: opB.id,
        phone: "+2348000000021",
        role: "CUSTOMER",
        isActive: true,
      },
    });

    const routerA = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "A Router",
        location: "Lagos",
        host: "10.0.0.1",
        username: "u",
        password: "p",
      },
    });
    const routerB = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: "B Router",
        location: "Abuja",
        host: "10.0.0.2",
        username: "u",
        password: "p",
      },
    });
    const planA = await prisma.plan.create({
      data: {
        operatorId: opA.id,
        routerId: routerA.id,
        name: "Plan A",
        price: 500,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
      },
    });
    const planB = await prisma.plan.create({
      data: {
        operatorId: opB.id,
        routerId: routerB.id,
        name: "Plan B",
        price: 1000,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
      },
    });

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await prisma.payment.create({
      data: {
        operatorId: opA.id,
        userId: userA1.id,
        planId: planA.id,
        amount: 500,
        status: "COMPLETED",
        createdAt: new Date(),
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opA.id,
        userId: userA1.id,
        planId: planA.id,
        amount: 300,
        status: "COMPLETED",
        createdAt: yesterday,
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opA.id,
        userId: userA1.id,
        planId: planA.id,
        amount: 999,
        status: "PENDING",
        createdAt: new Date(),
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opB.id,
        userId: userB1.id,
        planId: planB.id,
        amount: 2000,
        status: "COMPLETED",
        createdAt: new Date(),
      },
    });

    await prisma.session.create({
      data: {
        operatorId: opA.id,
        userId: userA1.id,
        planId: planA.id,
        routerId: routerA.id,
        status: "ACTIVE",
        sessionToken: "tok-a1",
        endTime: new Date(Date.now() + 3600_000),
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opA.id,
        userId: userA1.id,
        planId: planA.id,
        routerId: routerA.id,
        status: "EXPIRED",
        sessionToken: "tok-a2",
        endTime: yesterday,
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opB.id,
        userId: userB1.id,
        planId: planB.id,
        routerId: routerB.id,
        status: "ACTIVE",
        sessionToken: "tok-b1",
        endTime: new Date(Date.now() + 3600_000),
      },
    });

    const statsA = await operatorService.getDashboardStats(opA.id);
    assert.deepEqual(statsA, {
      totalUsers: 2,
      activeUsers: 1,
      totalRevenue: 800,
      todayRevenue: 500,
      activeSessions: 1,
      totalSessions: 2,
    });

    const statsAll = await operatorService.getDashboardStats(undefined);
    assert.deepEqual(statsAll, {
      totalUsers: 3,
      activeUsers: 2,
      totalRevenue: 2800,
      todayRevenue: 2500,
      activeSessions: 2,
      totalSessions: 3,
    });
  });

  test("getSettings and updateSettings read, trim, normalize, and reject missing operator", async () => {
    const op = await prisma.operator.create({
      data: {
        name: "Alpha WiFi",
        slug: "alpha-wifi",
        supportPhone: "+2348011111111",
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
      },
    });

    const initial = await operatorService.getSettings(op.id);
    assert.deepEqual(initial, {
      id: op.id,
      name: "Alpha WiFi",
      slug: "alpha-wifi",
      supportPhone: "+2348011111111",
      logoUrl: null,
      freeTrialEnabled: true,
      freeTrialDurationMinutes: 10,
    });

    const updated = await operatorService.updateSettings(op.id, {
      name: "  Alpha Fiber  ",
      supportPhone: "   ",
      freeTrialEnabled: false,
      freeTrialDurationMinutes: 25,
    });
    assert.equal(updated.name, "Alpha Fiber");
    assert.equal(updated.supportPhone, null);
    assert.equal(updated.freeTrialEnabled, false);
    assert.equal(updated.freeTrialDurationMinutes, 25);

    await assert.rejects(
      () => operatorService.getSettings("missing-op"),
      OperatorNotFoundError
    );
    await assert.rejects(
      () => operatorService.updateSettings("missing-op", { name: "Nope" }),
      OperatorNotFoundError
    );
  });

  test("uploadLogo validates payload, MIME, size, uploads via LogoStorage, and persists logoUrl", async () => {
    const op = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });

    await assert.rejects(
      () =>
        operatorService.uploadLogo(op.id, {
          mimeType: "image/png",
          buffer: Buffer.alloc(0),
        }),
      InvalidLogoError
    );

    await assert.rejects(
      () =>
        operatorService.uploadLogo(op.id, {
          mimeType: "image/gif",
          buffer: Buffer.from("GIF89a"),
        }),
      InvalidLogoError
    );

    await assert.rejects(
      () =>
        operatorService.uploadLogo(op.id, {
          mimeType: "image/png",
          buffer: Buffer.alloc(1024 * 1024 + 1, 0x41),
        }),
      InvalidLogoError
    );

    assert.equal(logoStorage.uploads.length, 0);

    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const result = await operatorService.uploadLogo(op.id, {
      mimeType: "image/jpg",
      buffer: pngBuffer,
      filename: "logo.jpg",
    });

    assert.equal(logoStorage.uploads.length, 1);
    assert.equal(logoStorage.uploads[0].operatorId, op.id);
    assert.equal(logoStorage.uploads[0].mimeType, "image/jpeg");
    assert.equal(result.logoUrl, logoStorage.uploads[0].url);
    assert.equal(result.operator.logoUrl, result.logoUrl);

    await assert.rejects(
      () =>
        operatorService.uploadLogo("missing-op", {
          mimeType: "image/png",
          buffer: pngBuffer,
        }),
      OperatorNotFoundError
    );
  });

  test("plan CRUD lists, creates, updates, deactivates, and enforces tenant ownership", async () => {
    const opA = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });
    const opB = await prisma.operator.create({
      data: { name: "Beta WiFi", slug: "beta-wifi" },
    });
    const routerA1 = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "Router A1",
        location: "Loc A1",
        host: "10.0.0.1",
        username: "u",
        password: "p",
      },
    });
    const routerA2 = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "Router A2",
        location: "Loc A2",
        host: "10.0.0.2",
        username: "u",
        password: "p",
      },
    });
    const routerB = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: "Router B",
        location: "Loc B",
        host: "10.0.0.3",
        username: "u",
        password: "p",
      },
    });

    await assert.rejects(
      () =>
        operatorService.createPlan({
          operatorId: opA.id,
          name: "Bad Plan",
          price: 100,
          duration: 1,
          dataLimit: "1GB",
          speedLimit: "5Mbps",
          routerId: routerB.id,
        }),
      RouterNotFoundError
    );

    const planA = await operatorService.createPlan({
      operatorId: opA.id,
      name: "Plan A",
      description: "First",
      price: 500,
      duration: 24,
      dataLimit: "Unlimited",
      speedLimit: "10Mbps",
      routerId: routerA1.id,
    });
    const planB = await operatorService.createPlan({
      operatorId: opB.id,
      name: "Plan B",
      price: 700,
      duration: 24,
      dataLimit: "Unlimited",
      speedLimit: "20Mbps",
      routerId: routerB.id,
    });

    const listedA = await operatorService.listPlans(opA.id);
    assert.equal(listedA.length, 1);
    assert.equal(listedA[0].id, planA.id);
    assert.equal(listedA[0].router?.name, "Router A1");
    assert.deepEqual(listedA[0]._count, { sessions: 0, payments: 0 });

    const listedAll = await operatorService.listPlans(undefined);
    assert.equal(listedAll.length, 2);

    await assert.rejects(
      () =>
        operatorService.updatePlan(planB.id, { name: "Hijack" }, opA.id),
      PlanNotFoundError
    );
    await assert.rejects(
      () =>
        operatorService.updatePlan(planA.id, { routerId: routerB.id }, opA.id),
      RouterNotFoundError
    );

    const updatedA = await operatorService.updatePlan(
      planA.id,
      { operatorId: opB.id, name: "Plan A Updated", routerId: routerA2.id },
      opA.id
    );
    assert.equal(updatedA.name, "Plan A Updated");
    assert.equal(updatedA.routerId, routerA2.id);
    assert.equal(updatedA.operatorId, opA.id);

    await assert.rejects(
      () => operatorService.deactivatePlan(planB.id, opA.id),
      PlanNotFoundError
    );
    await operatorService.deactivatePlan(planA.id, opA.id);
    const persisted = await prisma.plan.findUnique({ where: { id: planA.id } });
    assert.equal(persisted?.isActive, false);
  });

  test("checkDatabaseHealth reports ok when query succeeds and error when query throws", async () => {
    assert.deepEqual(await operatorService.checkDatabaseHealth(), {
      status: "ok",
      message: "Connected",
    });

    const failingPrisma = {
      $queryRaw: async () => {
        throw new Error("Connection refused");
      },
    } as any;
    const failingService = new OperatorService(
      failingPrisma,
      subscriptionService,
      logoStorage
    );
    assert.deepEqual(await failingService.checkDatabaseHealth(), {
      status: "error",
      message: "Connection refused",
    });
  });
});
