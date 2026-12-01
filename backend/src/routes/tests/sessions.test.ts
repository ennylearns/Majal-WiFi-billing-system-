import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { SessionService } from '../../services/sessionService';
import { UserAuthService } from '../../services/userAuthService';
import { createAuthenticateToken } from '../../middleware/auth';
import { FakeHotspot } from '../../services/hotspotClient';
import { createSessionsRouter } from '../sessions';

describe('Sessions Router - Integration Tests', () => {
  const JWT_SECRET = 'sessions_route_test_secret';
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let sessionService: SessionService;
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    sessionService = new SessionService(prisma, () => fakeHotspot);
    const userAuthService = new UserAuthService(prisma, sessionService, {
      jwtSecret: JWT_SECRET,
    });

    const app = express();
    app.use(express.json());
    app.use(
      '/api/sessions',
      createSessionsRouter({
        sessionService,
        authenticateToken: createAuthenticateToken(userAuthService),
      })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/sessions`;
  });

  beforeEach(() => {
    prisma._reset();
    fakeHotspot.reset();
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('GET /api/sessions rejects unauthenticated requests with 401', async () => {
    const res = await fetch(baseUrl);
    assert.equal(res.status, 401);
  });

  test('GET /api/sessions returns only authenticated user active unexpired sessions with numeric dataUsed', async () => {
    const user = await prisma.user.create({
      data: { phone: '+254700400001', role: 'CUSTOMER', isActive: true },
    });
    const otherUser = await prisma.user.create({
      data: { phone: '+254700400002', role: 'CUSTOMER', isActive: true },
    });
    const plan = await prisma.plan.create({
      data: {
        name: 'Hourly Express',
        price: 50,
        duration: 1,
        dataLimit: '1GB',
        speedLimit: '10Mbps',
      },
    });

    const future = new Date(Date.now() + 60 * 60 * 1000);
    const past = new Date(Date.now() - 60 * 60 * 1000);

    await prisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'active-user-tok',
        status: 'ACTIVE',
        dataUsed: BigInt(1536),
        endTime: future,
      },
    });
    await prisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'expired-user-tok',
        status: 'ACTIVE',
        dataUsed: BigInt(500),
        endTime: past,
      },
    });
    await prisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'terminated-user-tok',
        status: 'TERMINATED',
        dataUsed: BigInt(100),
        endTime: future,
      },
    });
    await prisma.session.create({
      data: {
        userId: otherUser.id,
        planId: plan.id,
        sessionToken: 'other-user-tok',
        status: 'ACTIVE',
        dataUsed: BigInt(200),
        endTime: future,
      },
    });

    const token = jwt.sign({ userId: user.id }, JWT_SECRET);
    const res = await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].sessionToken, 'active-user-tok');
    assert.equal(body.data[0].dataUsed, 1536);
    assert.equal(typeof body.data[0].dataUsed, 'number');
    assert.equal(body.data[0].plan.name, 'Hourly Express');
  });

  test('GET /api/sessions/token/:token returns active session with numeric dataUsed', async () => {
    const user = await prisma.user.create({
      data: { phone: '+254700400003', role: 'CUSTOMER', isActive: true },
    });
    const plan = await prisma.plan.create({
      data: {
        name: 'Token Plan',
        price: 100,
        duration: 2,
        dataLimit: '2GB',
        speedLimit: '15Mbps',
      },
    });
    await prisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'live-token-123',
        status: 'ACTIVE',
        dataUsed: BigInt(2048),
        endTime: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const res = await fetch(`${baseUrl}/token/live-token-123`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.sessionToken, 'live-token-123');
    assert.equal(body.data.dataUsed, 2048);
    assert.equal(typeof body.data.dataUsed, 'number');
    assert.equal(body.data.plan.name, 'Token Plan');
  });

  test('GET /api/sessions/token/:token returns 404 for unknown, terminated, or expired token', async () => {
    const missingRes = await fetch(`${baseUrl}/token/does-not-exist`);
    assert.equal(missingRes.status, 404);
    assert.deepEqual(await missingRes.json(), {
      success: false,
      error: 'Session not found or expired',
    });

    await prisma.session.create({
      data: {
        sessionToken: 'terminated-token',
        status: 'TERMINATED',
        endTime: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    const terminatedRes = await fetch(`${baseUrl}/token/terminated-token`);
    assert.equal(terminatedRes.status, 404);
    assert.deepEqual(await terminatedRes.json(), {
      success: false,
      error: 'Session not found or expired',
    });

    const expired = await prisma.session.create({
      data: {
        sessionToken: 'expired-token',
        status: 'ACTIVE',
        endTime: new Date(Date.now() - 60 * 1000),
      },
    });
    const expiredRes = await fetch(`${baseUrl}/token/expired-token`);
    assert.equal(expiredRes.status, 404);
    assert.deepEqual(await expiredRes.json(), {
      success: false,
      error: 'Session not found or expired',
    });

    const updated = await prisma.session.findUnique({ where: { id: expired.id } });
    assert.equal(updated?.status, 'TERMINATED');
  });
});
