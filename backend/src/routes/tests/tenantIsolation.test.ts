import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { createPublicRouter } from '../public';
import { RouterService } from '../../services/routerService';
import { SessionService } from '../../services/sessionService';
import { PaymentService } from '../../services/paymentService';
import { FakeHotspot } from '../../services/hotspotClient';
import { FakeWireguard } from '../../services/wireguardClient';
import { FakePaymentGateway } from '../../test-utils/fakePaymentGateway';

describe('Multi-Tenant Operator Isolation - Integration Tests', () => {
  const JWT_SECRET = 'tenant_isolation_test_secret';
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let fakeWireguard: FakeWireguard;
  let fakeGateway: FakePaymentGateway;
  let server: http.Server;
  let adminBaseUrl: string;
  let publicBaseUrl: string;
  const originalEnv = { ...process.env };

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    fakeWireguard = new FakeWireguard();
    fakeGateway = new FakePaymentGateway();

    const routerService = new RouterService(prisma, fakeWireguard, () => fakeHotspot, undefined, {
      jwtSecret: JWT_SECRET,
    });
    const sessionService = new SessionService(prisma, () => fakeHotspot);
    const paymentService = new PaymentService(prisma, fakeGateway, sessionService);

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(
      '/api/admin',
      createAdminRouter({ prisma, routerService, sessionService, paymentService })
    );
    app.use(
      '/api/public',
      createPublicRouter({ prisma, routerService, sessionService, paymentService })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;
    publicBaseUrl = `http://127.0.0.1:${port}/api/public`;
  });

  beforeEach(() => {
    prisma._reset();
    fakeHotspot.reset();
    fakeWireguard.clear();
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  async function seedTwoTenants() {
    const opA = await prisma.operator.create({
      data: { name: 'Alpha WiFi', slug: 'alpha-wifi' },
    });
    const opB = await prisma.operator.create({
      data: { name: 'Beta WiFi', slug: 'beta-wifi' },
    });

    const userOpA = await prisma.user.create({
      data: {
        operatorId: opA.id,
        email: 'owner@alpha.test',
        phone: '+2348000000001',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    const userOpB = await prisma.user.create({
      data: {
        operatorId: opB.id,
        email: 'owner@beta.test',
        phone: '+2348000000002',
        role: 'OPERATOR',
        isActive: true,
      },
    });

    const tokenA = jwt.sign(
      { userId: userOpA.id, role: 'OPERATOR', operatorId: opA.id },
      JWT_SECRET
    );
    const tokenB = jwt.sign(
      { userId: userOpB.id, role: 'OPERATOR', operatorId: opB.id },
      JWT_SECRET
    );

    const routerA = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: 'Alpha Router',
        location: 'Lagos',
        host: '10.250.0.2',
        port: 8728,
        username: 'admin',
        password: 'pwA',
        isActive: true,
      },
    });
    const routerB = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: 'Beta Router',
        location: 'Abuja',
        host: '10.250.0.3',
        port: 8728,
        username: 'admin',
        password: 'pwB',
        isActive: true,
      },
    });

    const planA = await prisma.plan.create({
      data: {
        operatorId: opA.id,
        name: 'Alpha 1H',
        price: 500,
        duration: 1,
        dataLimit: '1GB',
        speedLimit: '10Mbps',
        routerId: routerA.id,
        isActive: true,
      },
    });
    const planB = await prisma.plan.create({
      data: {
        operatorId: opB.id,
        name: 'Beta 1H',
        price: 1200,
        duration: 1,
        dataLimit: '2GB',
        speedLimit: '20Mbps',
        routerId: routerB.id,
        isActive: true,
      },
    });

    const customerA = await prisma.user.create({
      data: {
        operatorId: opA.id,
        phone: '+2348011111111',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const customerB = await prisma.user.create({
      data: {
        operatorId: opB.id,
        phone: '+2348022222222',
        role: 'CUSTOMER',
        isActive: true,
      },
    });

    const sessionA = await prisma.session.create({
      data: {
        operatorId: opA.id,
        userId: customerA.id,
        planId: planA.id,
        routerId: routerA.id,
        sessionToken: 'sess-alpha-1',
        macAddress: 'aa:aa:aa:aa:aa:01',
        status: 'ACTIVE',
      },
    });
    const sessionB = await prisma.session.create({
      data: {
        operatorId: opB.id,
        userId: customerB.id,
        planId: planB.id,
        routerId: routerB.id,
        sessionToken: 'sess-beta-1',
        macAddress: 'bb:bb:bb:bb:bb:01',
        status: 'ACTIVE',
      },
    });

    const paymentA = await prisma.payment.create({
      data: {
        operatorId: opA.id,
        userId: customerA.id,
        planId: planA.id,
        amount: 500,
        status: 'COMPLETED',
        paymentReference: 'ref-alpha-1',
      },
    });
    const paymentB = await prisma.payment.create({
      data: {
        operatorId: opB.id,
        userId: customerB.id,
        planId: planB.id,
        amount: 1200,
        status: 'COMPLETED',
        paymentReference: 'ref-beta-1',
      },
    });

    return {
      opA,
      opB,
      tokenA,
      tokenB,
      routerA,
      routerB,
      planA,
      planB,
      customerA,
      customerB,
      sessionA,
      sessionB,
      paymentA,
      paymentB,
    };
  }

  test('Operator A cannot read, update, or delete Operator B routers, plans, sessions, payments, or users', async () => {
    const {
      tokenA,
      routerA,
      routerB,
      planA,
      planB,
      customerA,
      customerB,
      sessionA,
      sessionB,
      paymentA,
    } = await seedTwoTenants();

    const headersA = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`,
    };

    const dashRes = await fetch(`${adminBaseUrl}/dashboard`, { headers: headersA });
    assert.equal(dashRes.status, 200);
    const dashBody = (await dashRes.json()) as any;
    assert.equal(dashBody.data.totalUsers, 1);
    assert.equal(dashBody.data.totalRevenue, 500);
    assert.equal(dashBody.data.totalSessions, 1);

    const routersRes = await fetch(`${adminBaseUrl}/routers`, { headers: headersA });
    assert.equal(routersRes.status, 200);
    const routersBody = (await routersRes.json()) as any;
    assert.equal(routersBody.data.length, 1);
    assert.equal(routersBody.data[0].id, routerA.id);

    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}`, {
          method: 'PUT',
          headers: headersA,
          body: JSON.stringify({ name: 'Hijacked' }),
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}`, {
          method: 'DELETE',
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}/provision-script`, {
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}/readiness`, {
          method: 'POST',
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}/interfaces`, {
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/routers/${routerB.id}/configure-hotspot`, {
          method: 'POST',
          headers: headersA,
          body: JSON.stringify({ ports: ['ether2'], antiShare: false }),
        })
      ).status,
      404
    );

    const persistedRouterB = await prisma.router.findUnique({ where: { id: routerB.id } });
    assert.equal(persistedRouterB?.name, 'Beta Router');

    const plansRes = await fetch(`${adminBaseUrl}/plans`, { headers: headersA });
    assert.equal(plansRes.status, 200);
    const plansBody = (await plansRes.json()) as any;
    assert.equal(plansBody.data.length, 1);
    assert.equal(plansBody.data[0].id, planA.id);

    assert.equal(
      (
        await fetch(`${adminBaseUrl}/plans`, {
          method: 'POST',
          headers: headersA,
          body: JSON.stringify({
            name: 'Cross-Tenant Plan',
            price: 100,
            duration: 1,
            dataLimit: '1GB',
            speedLimit: '5Mbps',
            routerId: routerB.id,
          }),
        })
      ).status,
      400
    );

    assert.equal(
      (
        await fetch(`${adminBaseUrl}/plans/${planB.id}`, {
          method: 'PUT',
          headers: headersA,
          body: JSON.stringify({ name: 'Hijacked Plan' }),
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/plans/${planB.id}`, {
          method: 'DELETE',
          headers: headersA,
        })
      ).status,
      404
    );

    const sessionsRes = await fetch(`${adminBaseUrl}/sessions`, { headers: headersA });
    assert.equal(sessionsRes.status, 200);
    const sessionsBody = (await sessionsRes.json()) as any;
    assert.equal(sessionsBody.data.sessions.length, 1);
    assert.equal(sessionsBody.data.sessions[0].id, sessionA.id);

    assert.equal(
      (
        await fetch(`${adminBaseUrl}/sessions/${sessionB.id}/terminate`, {
          method: 'POST',
          headers: headersA,
        })
      ).status,
      404
    );
    const persistedSessionB = await prisma.session.findUnique({ where: { id: sessionB.id } });
    assert.equal(persistedSessionB?.status, 'ACTIVE');

    const paymentsRes = await fetch(`${adminBaseUrl}/payments`, { headers: headersA });
    assert.equal(paymentsRes.status, 200);
    const paymentsBody = (await paymentsRes.json()) as any;
    assert.equal(paymentsBody.data.payments.length, 1);
    assert.equal(paymentsBody.data.payments[0].id, paymentA.id);
    assert.equal(paymentsBody.totals.revenue, 500);
    assert.equal(paymentsBody.totals.count, 1);

    const usersRes = await fetch(`${adminBaseUrl}/users`, { headers: headersA });
    assert.equal(usersRes.status, 200);
    const usersBody = (await usersRes.json()) as any;
    assert.ok(usersBody.data.users.some((u: any) => u.id === customerA.id));
    assert.ok(!usersBody.data.users.some((u: any) => u.id === customerB.id));

    assert.equal(
      (await fetch(`${adminBaseUrl}/users/${customerB.id}/sessions`, { headers: headersA })).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/users/${customerB.id}/terminate-sessions`, {
          method: 'POST',
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${adminBaseUrl}/users/${customerB.id}/toggle-active`, {
          method: 'POST',
          headers: headersA,
        })
      ).status,
      404
    );
    assert.equal(
      (await fetch(`${adminBaseUrl}/users/${customerB.id}/mac-bindings`, { headers: headersA }))
        .status,
      404
    );
  });

  test('two Operators can register the same WiFi customer phone independently while duplicate phone within same Operator fails', async () => {
    const { opA, opB, planA, planB } = await seedTwoTenants();
    const sharedPhone = '+2348099998888';

    const payResA = await fetch(`${publicBaseUrl}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: planA.id,
        amount: planA.price,
        phone: sharedPhone,
      }),
    });
    assert.equal(payResA.status, 200);

    const payResB = await fetch(`${publicBaseUrl}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: planB.id,
        amount: planB.price,
        phone: sharedPhone,
      }),
    });
    assert.equal(payResB.status, 200);

    const userA = await prisma.user.findUnique({
      where: { operatorId_phone: { operatorId: opA.id, phone: sharedPhone } },
    });
    const userB = await prisma.user.findUnique({
      where: { operatorId_phone: { operatorId: opB.id, phone: sharedPhone } },
    });

    assert.ok(userA);
    assert.ok(userB);
    assert.notEqual(userA.id, userB.id);
    assert.equal(userA.operatorId, opA.id);
    assert.equal(userB.operatorId, opB.id);

    await assert.rejects(() =>
      prisma.user.create({
        data: {
          operatorId: opA.id,
          phone: sharedPhone,
          role: 'CUSTOMER',
        },
      })
    );
  });

  test('Free Trial on Operator A does not trigger Trial Cooldown on Operator B', async () => {
    const { routerA, routerB } = await seedTwoTenants();
    const sharedMac = 'aa:11:22:33:44:55';

    const startA = await fetch(`${publicBaseUrl}/trial/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routerId: routerA.id, macAddress: sharedMac }),
    });
    assert.equal(startA.status, 201);

    const statusARes = await fetch(
      `${publicBaseUrl}/trial/status?macAddress=${encodeURIComponent(sharedMac)}&routerId=${routerA.id}`
    );
    assert.equal(statusARes.status, 200);
    const statusABody = (await statusARes.json()) as any;
    assert.equal(statusABody.data.status, 'ACTIVE');
    assert.equal(statusABody.data.isEligible, false);

    const statusBRes = await fetch(
      `${publicBaseUrl}/trial/status?macAddress=${encodeURIComponent(sharedMac)}&routerId=${routerB.id}`
    );
    assert.equal(statusBRes.status, 200);
    const statusBBody = (await statusBRes.json()) as any;
    assert.equal(statusBBody.data.status, 'ELIGIBLE');
    assert.equal(statusBBody.data.isEligible, true);
    assert.equal(statusBBody.data.inCooldown, false);

    const startB = await fetch(`${publicBaseUrl}/trial/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routerId: routerB.id, macAddress: sharedMac }),
    });
    assert.equal(startB.status, 201);
  });

  test('public router and plan lookups filter by operator slug and default safely when unscoped', async () => {
    const { opA, routerA, routerB, planA, planB } = await seedTwoTenants();

    const unscopedNoMajalRes = await fetch(`${publicBaseUrl}/routers`);
    assert.equal(unscopedNoMajalRes.status, 200);
    const unscopedNoMajalBody = (await unscopedNoMajalRes.json()) as any;
    assert.equal(unscopedNoMajalBody.data.length, 0);

    const majalOp = await prisma.operator.create({
      data: { name: 'Majal ISP', slug: 'majal' },
    });
    const majalRouter = await prisma.router.create({
      data: {
        operatorId: majalOp.id,
        name: 'Majal Router',
        location: 'Kano',
        host: '10.200.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
        isActive: true,
      },
    });

    const unscopedWithMajalRes = await fetch(`${publicBaseUrl}/routers`);
    assert.equal(unscopedWithMajalRes.status, 200);
    const unscopedWithMajalBody = (await unscopedWithMajalRes.json()) as any;
    assert.equal(unscopedWithMajalBody.data.length, 1);
    assert.equal(unscopedWithMajalBody.data[0].id, majalRouter.id);
    assert.ok(!unscopedWithMajalBody.data.some((r: any) => r.id === routerB.id));

    const routersRes = await fetch(`${publicBaseUrl}/routers?slug=${opA.slug}`);
    assert.equal(routersRes.status, 200);
    const routersBody = (await routersRes.json()) as any;
    assert.equal(routersBody.data.length, 1);
    assert.equal(routersBody.data[0].id, routerA.id);
    assert.ok(!routersBody.data.some((r: any) => r.id === routerB.id));

    const plansRes = await fetch(`${publicBaseUrl}/plans?slug=${opA.slug}`);
    assert.equal(plansRes.status, 200);
    const plansBody = (await plansRes.json()) as any;
    assert.equal(plansBody.data.length, 1);
    assert.equal(plansBody.data[0].id, planA.id);
    assert.ok(!plansBody.data.some((p: any) => p.id === planB.id));

    const plansByRouterRes = await fetch(
      `${publicBaseUrl}/plans?routerId=${encodeURIComponent(routerB.id)}`
    );
    assert.equal(plansByRouterRes.status, 200);
    const plansByRouterBody = (await plansByRouterRes.json()) as any;
    assert.equal(plansByRouterBody.data.length, 1);
    assert.equal(plansByRouterBody.data[0].id, planB.id);
    assert.ok(!plansByRouterBody.data.some((p: any) => p.id === planA.id));
  });
});
