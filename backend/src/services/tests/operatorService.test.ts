import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { SubscriptionService } from "../subscriptionService";
import { FakeLogoStorage } from "../logoStorage";
import {
  InvalidLogoError,
  InvalidMaxRoutersError,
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
      () => operatorService.updatePlan(planB.id, { name: "Hijack" }, opA.id),
      PlanNotFoundError
    );
    await assert.rejects(
      () =>
        operatorService.updatePlan(planA.id, { routerId: routerB.id }, opA.id),
      RouterNotFoundError
    );

    const updatedA = await operatorService.updatePlan(
      planA.id,
      {
        operatorId: opB.id,
        name: "Plan A Updated",
        routerId: routerA2.id,
      } as any,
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

  test("resolvePublicOperatorId resolves by operatorId, slug, routerId, or default majal", async () => {
    const majal = await prisma.operator.create({
      data: { name: "Majal HQ", slug: "majal" },
    });
    const opA = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });
    const routerA = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "Router A",
        location: "Lagos",
        host: "10.0.0.10",
        username: "u",
        password: "p",
      },
    });

    assert.equal(
      await operatorService.resolvePublicOperatorId({
        operatorId: "  explicit-id  ",
        slug: "alpha-wifi",
      }),
      "explicit-id"
    );
    assert.equal(
      await operatorService.resolvePublicOperatorId({ slug: "alpha-wifi" }),
      opA.id
    );
    assert.equal(
      await operatorService.resolvePublicOperatorId({ slug: "missing-slug" }),
      null
    );
    assert.equal(
      await operatorService.resolvePublicOperatorId({ routerId: routerA.id }),
      opA.id
    );
    assert.equal(
      await operatorService.resolvePublicOperatorId({ routerId: "missing-r" }),
      null
    );
    assert.equal(await operatorService.resolvePublicOperatorId({}), majal.id);
    assert.equal(
      await operatorService.resolveOperatorIdByRouterId(routerA.id),
      opA.id
    );
    assert.equal(
      await operatorService.resolveOperatorIdByRouterId("missing-r"),
      null
    );
  });

  test("listPublicRouters and listPublicPlans filter by operator, exact routerId, and fuzzy router match", async () => {
    const opA = await prisma.operator.create({
      data: { name: "Alpha WiFi", slug: "alpha-wifi" },
    });
    const opB = await prisma.operator.create({
      data: { name: "Beta WiFi", slug: "beta-wifi" },
    });

    const routerA1 = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "Lobby AP",
        location: "Victoria Island",
        host: "10.0.1.1",
        username: "u",
        password: "p",
        isActive: true,
      },
    });
    await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: "Offline AP",
        location: "Ikoyi",
        host: "10.0.1.2",
        username: "u",
        password: "p",
        isActive: false,
      },
    });
    const routerB1 = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: "Lobby AP",
        location: "Abuja",
        host: "10.0.2.1",
        username: "u",
        password: "p",
        isActive: true,
      },
    });

    const planA = await prisma.plan.create({
      data: {
        operatorId: opA.id,
        routerId: routerA1.id,
        name: "Day Pass",
        price: 500,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opA.id,
        routerId: routerA1.id,
        name: "Archived Pass",
        price: 200,
        duration: 12,
        dataLimit: "1GB",
        speedLimit: "5Mbps",
        isActive: false,
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opB.id,
        routerId: routerB1.id,
        name: "Beta Pass",
        price: 800,
        duration: 24,
        dataLimit: "Unlimited",
        speedLimit: "20Mbps",
        isActive: true,
      },
    });

    const publicRouters = await operatorService.listPublicRouters(opA.id);
    assert.deepEqual(publicRouters, [
      { id: routerA1.id, name: "Lobby AP", location: "Victoria Island" },
    ]);

    const exactPlans = await operatorService.listPublicPlans({
      operatorId: opA.id,
      routerId: routerA1.id,
    });
    assert.equal(exactPlans.length, 1);
    assert.equal(exactPlans[0].id, planA.id);

    const fuzzyByName = await operatorService.listPublicPlans({
      operatorId: opA.id,
      router: "lobby ap",
    });
    assert.equal(fuzzyByName.length, 1);
    assert.equal(fuzzyByName[0].id, planA.id);

    const fuzzyByLocation = await operatorService.listPublicPlans({
      operatorId: opA.id,
      router: "VICTORIA ISLAND",
    });
    assert.equal(fuzzyByLocation.length, 1);
    assert.equal(fuzzyByLocation[0].id, planA.id);

    const fuzzyMiss = await operatorService.listPublicPlans({
      operatorId: opA.id,
      router: "abuja",
    });
    assert.deepEqual(fuzzyMiss, []);
  });

  test("getPortalBootstrap resolves by slug or fuzzy router, evaluates soft lock, and throws typed not-found errors", async () => {
    const expiredDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const op = await prisma.operator.create({
      data: {
        name: "Locked Cafe",
        slug: "locked-cafe",
        supportPhone: "+2348099999999",
        logoUrl: "https://cdn.example.com/logo.png",
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 15,
        billingExempt: false,
        subscriptionStatus: "SOFT_LOCKED",
        subscriptionExpiresAt: expiredDate,
        graceEndsAt: expiredDate,
      },
    });
    const activeRouter = await prisma.router.create({
      data: {
        operatorId: op.id,
        name: "Main Hall",
        location: "Lekki Phase 1",
        host: "10.0.3.1",
        username: "u",
        password: "p",
        isActive: true,
      },
    });
    const inactiveRouter = await prisma.router.create({
      data: {
        operatorId: op.id,
        name: "Old Router",
        location: "Yaba",
        host: "10.0.3.2",
        username: "u",
        password: "p",
        isActive: false,
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: op.id,
        routerId: activeRouter.id,
        name: "Hourly",
        price: 300,
        duration: 1,
        dataLimit: "Unlimited",
        speedLimit: "10Mbps",
        isActive: true,
      },
    });

    const bySlug = await operatorService.getPortalBootstrap({
      slug: "  LOCKED-CAFE  ",
    });
    assert.equal(bySlug.operator.id, op.id);
    assert.equal(bySlug.operator.name, "Locked Cafe");
    assert.equal(bySlug.operator.subscriptionStatus, "SOFT_LOCKED");
    assert.equal(bySlug.operator.serviceUnavailable, true);
    assert.deepEqual(bySlug.routers, [
      { id: activeRouter.id, name: "Main Hall", location: "Lekki Phase 1" },
    ]);
    assert.equal(bySlug.plans.length, 1);
    assert.equal(bySlug.plans[0].id, plan.id);

    const byFuzzyRouter = await operatorService.getPortalBootstrap({
      router: "lekki phase 1",
    });
    assert.equal(byFuzzyRouter.operator.id, op.id);

    await assert.rejects(
      () => operatorService.getPortalBootstrap({ slug: "does-not-exist" }),
      OperatorNotFoundError
    );
    await assert.rejects(
      () => operatorService.getPortalBootstrap({ routerId: inactiveRouter.id }),
      RouterNotFoundError
    );
    await assert.rejects(
      () => operatorService.getPortalBootstrap({ routerId: "missing-router" }),
      RouterNotFoundError
    );
  });

  test("platform operator summaries and mutations aggregate volume, validate maxRouters, toggle exempt, and wrap subscription actions", async () => {
    const op = await prisma.operator.create({
      data: {
        name: "Gamma WiFi",
        slug: "gamma-wifi",
        billingExempt: false,
        maxRouters: 3,
      },
    });
    const user = await prisma.user.create({
      data: {
        operatorId: op.id,
        phone: "+2348012345678",
        role: "CUSTOMER",
      },
    });
    const router = await prisma.router.create({
      data: {
        operatorId: op.id,
        name: "Gamma AP",
        location: "Kano",
        host: "10.0.4.1",
        username: "u",
        password: "p",
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: op.id,
        routerId: router.id,
        name: "Weekly",
        price: 1500,
        duration: 168,
        dataLimit: "Unlimited",
        speedLimit: "20Mbps",
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: op.id,
        userId: user.id,
        planId: plan.id,
        amount: 1500,
        status: "COMPLETED",
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: op.id,
        userId: user.id,
        planId: plan.id,
        amount: 999,
        status: "PENDING",
      },
    });

    const summaries = await operatorService.listOperatorSummaries();
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].id, op.id);
    assert.equal(summaries[0].routerCount, 1);
    assert.equal(summaries[0].totalPaymentVolume, 1500);
    assert.equal(summaries[0].rawSubscriptionStatus, op.subscriptionStatus);

    const toggled = await operatorService.setBillingExempt(op.id);
    assert.equal(toggled.billingExempt, true);
    assert.equal(toggled.subscriptionStatus, "EXEMPT");

    const explicitlyUnset = await operatorService.setBillingExempt(
      op.id,
      false
    );
    assert.equal(explicitlyUnset.billingExempt, false);

    await assert.rejects(
      () => operatorService.setBillingExempt("missing-op", true),
      OperatorNotFoundError
    );

    await assert.rejects(
      () => operatorService.updateMaxRouters(op.id, 0),
      InvalidMaxRoutersError
    );
    await assert.rejects(
      () => operatorService.updateMaxRouters(op.id, 1001),
      InvalidMaxRoutersError
    );
    await assert.rejects(
      () => operatorService.updateMaxRouters(op.id, 2.5),
      InvalidMaxRoutersError
    );
    await assert.rejects(
      () => operatorService.updateMaxRouters("missing-op", 5),
      OperatorNotFoundError
    );

    const capped = await operatorService.updateMaxRouters(op.id, 12);
    assert.equal(capped.maxRouters, 12);

    const granted = await operatorService.grantSubscriptionDays(op.id, 14);
    assert.equal(granted.subscriptionStatus, "ACTIVE");
    assert.equal(granted.routerCount, 1);
    assert.equal(granted.totalPaymentVolume, 1500);
    assert.ok(granted.expiryDate);

    const suspended = await operatorService.suspendOperator(op.id);
    assert.equal(suspended.subscriptionStatus, "SUSPENDED");
    assert.equal(suspended.rawSubscriptionStatus, "SUSPENDED");

    const unsuspended = await operatorService.unsuspendOperator(op.id);
    assert.equal(unsuspended.subscriptionStatus, "ACTIVE");
    assert.equal(unsuspended.rawSubscriptionStatus, "ACTIVE");

    await assert.rejects(
      () => operatorService.grantSubscriptionDays("missing-op", 10),
      OperatorNotFoundError
    );
    await assert.rejects(
      () => operatorService.suspendOperator("missing-op"),
      OperatorNotFoundError
    );
    await assert.rejects(
      () => operatorService.unsuspendOperator("missing-op"),
      OperatorNotFoundError
    );
  });
});
