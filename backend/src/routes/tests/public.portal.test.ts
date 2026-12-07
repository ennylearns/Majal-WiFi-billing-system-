import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createPublicRouter } from '../public';
import { SessionService } from '../../services/sessionService';
import { PaymentService } from '../../services/paymentService';
import { FakeHotspot } from '../../services/hotspotClient';

describe('Public Portal Bootstrap & Free Trial Config - /api/public', () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let server: http.Server;
  let baseUrl: string;
  let opAId: string;
  let opBId: string;
  let routerAId: string;
  let routerBId: string;

  before(async () => {
    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    const sessionService = new SessionService(prisma, () => fakeHotspot);
    const paymentService = new PaymentService(prisma, undefined, sessionService);

    const app = express();
    app.use(express.json());
    app.use('/api/public', createPublicRouter({ prisma, sessionService, paymentService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/public`;

    const opA = await prisma.operator.create({
      data: {
        name: 'Alpha WiFi',
        slug: 'alpha-wifi',
        supportPhone: '+2348011111111',
        logoUrl: 'https://cdn.example.com/alpha.png',
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 25,
      },
    });
    opAId = opA.id;

    const opB = await prisma.operator.create({
      data: {
        name: 'Beta Net',
        slug: 'beta-net',
        supportPhone: '+2348022222222',
        logoUrl: 'https://cdn.example.com/beta.png',
        freeTrialEnabled: false,
        freeTrialDurationMinutes: 15,
      },
    });
    opBId = opB.id;

    const routerA = await prisma.router.create({
      data: {
        operatorId: opAId,
        name: 'Alpha Hub',
        location: 'Lagos',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
        isActive: true,
      },
    });
    routerAId = routerA.id;

    const routerB = await prisma.router.create({
      data: {
        operatorId: opBId,
        name: 'Beta Hub',
        location: 'Abuja',
        host: '10.250.0.20',
        port: 8728,
        username: 'admin',
        password: 'pw',
        isActive: true,
      },
    });
    routerBId = routerB.id;

    await prisma.plan.create({
      data: {
        operatorId: opAId,
        routerId: routerAId,
        name: 'Alpha 1GB',
        price: 500,
        duration: 24,
        dataLimit: '1GB',
        speedLimit: '10M/10M',
        isActive: true,
      },
    });

    await prisma.plan.create({
      data: {
        operatorId: opAId,
        routerId: routerAId,
        name: 'Alpha Inactive',
        price: 900,
        duration: 24,
        dataLimit: '5GB',
        speedLimit: '10M/10M',
        isActive: false,
      },
    });

    await prisma.plan.create({
      data: {
        operatorId: opBId,
        routerId: routerBId,
        name: 'Beta 2GB',
        price: 1000,
        duration: 48,
        dataLimit: '2GB',
        speedLimit: '20M/20M',
        isActive: true,
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    fakeHotspot.reset();
  });

  test('GET /api/public/portal/:slug returns branding, routers, and active plans strictly for that operator', async () => {
    const res = await fetch(`${baseUrl}/portal/alpha-wifi`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.deepEqual(body.data.operator, {
      id: opAId,
      name: 'Alpha WiFi',
      slug: 'alpha-wifi',
      logoUrl: 'https://cdn.example.com/alpha.png',
      supportPhone: '+2348011111111',
      freeTrialEnabled: true,
      freeTrialDurationMinutes: 25,
      subscriptionStatus: 'TRIAL',
      serviceUnavailable: false,
    });
    assert.equal(body.data.routers.length, 1);
    assert.equal(body.data.routers[0].id, routerAId);
    assert.equal(body.data.plans.length, 1);
    assert.equal(body.data.plans[0].name, 'Alpha 1GB');
  });

  test('GET /api/public/portal?routerId= resolves operator branding and tenant-scoped catalog', async () => {
    const res = await fetch(`${baseUrl}/portal?routerId=${encodeURIComponent(routerBId)}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.operator.id, opBId);
    assert.equal(body.data.operator.name, 'Beta Net');
    assert.equal(body.data.operator.freeTrialEnabled, false);
    assert.equal(body.data.operator.freeTrialDurationMinutes, 15);
    assert.equal(body.data.routers.length, 1);
    assert.equal(body.data.routers[0].id, routerBId);
    assert.equal(body.data.plans.length, 1);
    assert.equal(body.data.plans[0].name, 'Beta 2GB');
  });

  test('GET /api/public/portal returns 404 for unknown slug and 400 when missing params', async () => {
    const missing = await fetch(`${baseUrl}/portal`);
    assert.equal(missing.status, 400);

    const notFound = await fetch(`${baseUrl}/portal/does-not-exist`);
    assert.equal(notFound.status, 404);
  });

  test('POST /api/public/trial/start enforces freeTrialEnabled=false with 403', async () => {
    const statusRes = await fetch(
      `${baseUrl}/trial/status?macAddress=00:11:22:33:44:99&routerId=${encodeURIComponent(routerBId)}`
    );
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.data.isEligible, false);
    assert.equal(statusBody.data.freeTrialEnabled, false);

    const startRes = await fetch(`${baseUrl}/trial/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: routerBId,
        macAddress: '00:11:22:33:44:99',
      }),
    });
    assert.equal(startRes.status, 403);
  });

  test('POST /api/public/trial/start uses operator freeTrialDurationMinutes', async () => {
    const startRes = await fetch(`${baseUrl}/trial/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: routerAId,
        macAddress: '00:11:22:33:44:88',
      }),
    });
    assert.equal(startRes.status, 201);
    const body = (await startRes.json()) as any;
    assert.equal(body.data.session.durationMinutes, 25);

    const startMs = new Date(body.data.session.startTime).getTime();
    const endMs = new Date(body.data.session.endTime).getTime();
    assert.equal(Math.round((endMs - startMs) / 60000), 25);

    assert.deepEqual(fakeHotspot.profiles.get('trial_25m'), {
      name: 'trial_25m',
      rateLimit: '2M/1M',
      sessionTimeout: '25m',
    });
  });
});
