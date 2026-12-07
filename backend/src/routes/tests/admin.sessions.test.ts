import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { ListSessionsParams, SessionService } from '../../services/sessionService';
import { FakeHotspot } from '../../services/hotspotClient';

describe('Admin Session Endpoints - Integration Tests', () => {
  const JWT_SECRET = 'test_jwt_secret_for_admin_sessions';
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let sessionService: SessionService;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let nonAdminToken: string;
  let testOperatorId: string;
  const originalEnv = { ...process.env };

  async function seedAuthUsers() {
    const operator = await prisma.operator.create({
      data: { name: 'Session Test Op', slug: `sess-op-${Date.now()}-${Math.random()}` },
    });
    testOperatorId = operator.id;
    const adminUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: '+254700500001',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    const nonAdminUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: '+254700500002',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    adminToken = jwt.sign({ userId: adminUser.id, role: 'OPERATOR', operatorId: testOperatorId }, JWT_SECRET);
    nonAdminToken = jwt.sign({ userId: nonAdminUser.id, role: 'CUSTOMER', operatorId: testOperatorId }, JWT_SECRET);
    return { adminUser, nonAdminUser };
  }

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    sessionService = new SessionService(prisma, () => fakeHotspot);

    const app = express();
    app.use(express.json());
    app.use('/api/admin', createAdminRouter({ prisma, sessionService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/admin`;
  });

  beforeEach(async () => {
    prisma._reset();
    fakeHotspot.reset();
    await seedAuthUsers();
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('rejects unauthenticated requests with 401 and non-admin requests with 403', async () => {
    const endpoints = [
      { url: `${baseUrl}/sessions`, method: 'GET' },
      { url: `${baseUrl}/sessions/any-id/terminate`, method: 'POST' },
    ];

    for (const ep of endpoints) {
      const unauthRes = await fetch(ep.url, { method: ep.method });
      assert.equal(unauthRes.status, 401);

      const forbiddenRes = await fetch(ep.url, {
        method: ep.method,
        headers: { Authorization: `Bearer ${nonAdminToken}` },
      });
      assert.equal(forbiddenRes.status, 403);
    }
  });

  test('GET /api/admin/sessions supports pagination and status filtering', async () => {
    const sessionUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: '+254700500010',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: 'Pro 24h',
        price: 150,
        duration: 24,
        dataLimit: '5GB',
        speedLimit: '25Mbps',
      },
    });

    await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        userId: sessionUser.id,
        planId: plan.id,
        sessionToken: 'admin-sess-1',
        status: 'ACTIVE',
        startTime: new Date('2026-03-01T10:00:00Z'),
      },
    });
    await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        userId: sessionUser.id,
        planId: plan.id,
        sessionToken: 'admin-sess-2',
        status: 'TERMINATED',
        startTime: new Date('2026-03-02T10:00:00Z'),
      },
    });
    await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        userId: sessionUser.id,
        planId: plan.id,
        sessionToken: 'admin-sess-3',
        status: 'ACTIVE',
        startTime: new Date('2026-03-03T10:00:00Z'),
      },
    });

    const pageRes = await fetch(`${baseUrl}/sessions?page=1&limit=2`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(pageRes.status, 200);
    const pageBody = (await pageRes.json()) as any;
    assert.equal(pageBody.success, true);
    assert.equal(pageBody.data.sessions.length, 2);
    assert.deepEqual(pageBody.data.pagination, {
      page: 1,
      limit: 2,
      total: 3,
      pages: 2,
    });
    assert.equal(pageBody.data.sessions[0].sessionToken, 'admin-sess-3');
    assert.deepEqual(pageBody.data.sessions[0].user, {
      phone: '+254700500010',
    });
    assert.deepEqual(pageBody.data.sessions[0].plan, {
      name: 'Pro 24h',
      price: 150,
    });

    const filteredRes = await fetch(`${baseUrl}/sessions?status=TERMINATED`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(filteredRes.status, 200);
    const filteredBody = (await filteredRes.json()) as any;
    assert.equal(filteredBody.data.sessions.length, 1);
    assert.equal(filteredBody.data.sessions[0].sessionToken, 'admin-sess-2');
    assert.deepEqual(filteredBody.data.pagination, {
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
  });

  test('GET /api/admin/sessions delegates query params to injected sessionService.listSessions', async () => {
    let capturedParams: ListSessionsParams | undefined;
    const customSessionService = new SessionService(prisma, () => fakeHotspot);
    customSessionService.listSessions = async (params?: ListSessionsParams) => {
      capturedParams = params;
      return {
        sessions: [],
        pagination: { page: 3, limit: 5, total: 0, pages: 0 },
      };
    };

    const customApp = express();
    customApp.use(express.json());
    customApp.use('/api/admin', createAdminRouter({ prisma, sessionService: customSessionService }));

    const customServer = http.createServer(customApp);
    await new Promise<void>((resolve) => customServer.listen(0, () => resolve()));
    const customPort = (customServer.address() as AddressInfo).port;

    try {
      const res = await fetch(`http://127.0.0.1:${customPort}/api/admin/sessions?page=3&limit=5&status=EXPIRED`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.deepEqual(capturedParams, { page: 3, limit: 5, status: 'EXPIRED', operatorId: testOperatorId });
      assert.deepEqual(body, {
        success: true,
        data: {
          sessions: [],
          pagination: { page: 3, limit: 5, total: 0, pages: 0 },
        },
      });
    } finally {
      await new Promise<void>((resolve) => customServer.close(() => resolve()));
    }
  });

  test('POST /api/admin/sessions/:id/terminate returns 200, marks session TERMINATED, and cleans up hotspot user', async () => {
    const routerRecord = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: 'Session Router',
        location: 'Hall A',
        host: '10.250.0.21',
        port: 8728,
        username: 'admin',
        password: 'pw',
      },
    });
    await fakeHotspot.createHotspotUser('term-tok-1', 'term-tok-1', 'plan_1');
    const session = await prisma.session.create({
      data: {
        operatorId: testOperatorId,
        routerId: routerRecord.id,
        sessionToken: 'term-tok-1',
        status: 'ACTIVE',
      },
    });

    const res = await fetch(`${baseUrl}/sessions/${session.id}/terminate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      success: true,
      message: 'Session terminated successfully',
    });

    const updated = await prisma.session.findUnique({ where: { id: session.id } });
    assert.equal(updated?.status, 'TERMINATED');
    assert.equal(fakeHotspot.users.has('term-tok-1'), false);
  });

  test('POST /api/admin/sessions/:id/terminate returns 404 when session is missing', async () => {
    const res = await fetch(`${baseUrl}/sessions/missing-session-id/terminate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), {
      success: false,
      error: 'Session not found',
    });
  });

  test('POST /api/admin/sessions/:id/terminate returns 500 on unexpected service failure', async () => {
    const failingSessionService = new SessionService(prisma, () => fakeHotspot);
    failingSessionService.terminateSession = async () => {
      throw new Error('Unexpected database error');
    };

    const customApp = express();
    customApp.use(express.json());
    customApp.use('/api/admin', createAdminRouter({ prisma, sessionService: failingSessionService }));

    const customServer = http.createServer(customApp);
    await new Promise<void>((resolve) => customServer.listen(0, () => resolve()));
    const customPort = (customServer.address() as AddressInfo).port;

    try {
      const res = await fetch(`http://127.0.0.1:${customPort}/api/admin/sessions/any-id/terminate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), {
        success: false,
        error: 'Failed to terminate session',
      });
    } finally {
      await new Promise<void>((resolve) => customServer.close(() => resolve()));
    }
  });
});
