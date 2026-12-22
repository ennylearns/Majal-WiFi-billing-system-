import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { SessionService } from '../../services/sessionService';
import { FakeHotspot } from '../../services/hotspotClient';

describe('Admin User Action Endpoints - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let customerToken: string;
  let adminUserId: string;
  let customerUserId: string;
  let targetUserId: string;
  const originalEnv = { ...process.env };
  const JWT_SECRET = 'test_jwt_secret_for_user_tests';

  function setup() {
    const mockPrisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const sessionService = new SessionService(mockPrisma, () => hotspot);
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use('/api/admin', createAdminRouter({ prisma: mockPrisma, sessionService }));
    return { prisma: mockPrisma, fakeHotspot: hotspot, app };
  }

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    const ctx = setup();
    prisma = ctx.prisma;
    fakeHotspot = ctx.fakeHotspot;

    server = http.createServer(ctx.app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/admin`;

    const operator = await prisma.operator.create({
      data: { name: 'Users Test Op', slug: `users-op-${Date.now()}` },
    });
    const testOperatorId = operator.id;

    const adminUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254700${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'OPERATOR',
        isActive: true,
      },
    });
    adminUserId = adminUser.id;
    adminToken = jwt.sign({ userId: adminUser.id, role: 'OPERATOR', operatorId: testOperatorId }, JWT_SECRET);

    const customerUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254711${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    customerUserId = customerUser.id;
    customerToken = jwt.sign({ userId: customerUser.id, role: 'CUSTOMER', operatorId: testOperatorId }, JWT_SECRET);

    const targetUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254722${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    targetUserId = targetUser.id;
  });

  after(async () => {
    process.env = originalEnv;
    await prisma.session.deleteMany({
      where: { userId: { in: [targetUserId, customerUserId, adminUserId] } },
    });
    await prisma.payment.deleteMany({
      where: { userId: { in: [targetUserId, customerUserId, adminUserId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [targetUserId, customerUserId, adminUserId] } },
    });
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('all four user action endpoints reject unauthenticated requests with 401', async () => {
    const endpoints = [
      { url: `${baseUrl}/users/${targetUserId}/sessions`, method: 'GET' },
      { url: `${baseUrl}/users/${targetUserId}/terminate-sessions`, method: 'POST' },
      { url: `${baseUrl}/users/${targetUserId}/toggle-active`, method: 'POST' },
      { url: `${baseUrl}/users/${targetUserId}/mac-bindings`, method: 'GET' },
    ];

    for (const ep of endpoints) {
      const res = await fetch(ep.url, { method: ep.method });
      assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.url}`);
    }
  });

  test('all four user action endpoints reject non-admin requests with 403', async () => {
    const endpoints = [
      { url: `${baseUrl}/users/${targetUserId}/sessions`, method: 'GET' },
      { url: `${baseUrl}/users/${targetUserId}/terminate-sessions`, method: 'POST' },
      { url: `${baseUrl}/users/${targetUserId}/toggle-active`, method: 'POST' },
      { url: `${baseUrl}/users/${targetUserId}/mac-bindings`, method: 'GET' },
    ];

    for (const ep of endpoints) {
      const res = await fetch(ep.url, {
        method: ep.method,
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.equal(res.status, 403, `Expected 403 for ${ep.method} ${ep.url}`);
    }
  });

  test('POST /api/admin/users/:id/terminate-sessions sets all ACTIVE sessions to TERMINATED and returns count', async () => {
    const opId = (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!;
    const router = await prisma.router.create({
      data: {
        operatorId: opId,
        name: 'Terminate Test Router',
        location: 'Hall B',
        host: '10.250.0.31',
        username: 'admin',
        password: 'pw',
      },
    });
    const tok1 = `token_active_1_${Date.now()}`;
    const tok2 = `token_active_2_${Date.now()}`;
    const tokExp = `token_expired_${Date.now()}`;
    fakeHotspot.users.set('AA:BB:CC:DD:EE:01', {
      username: 'AA:BB:CC:DD:EE:01',
      password: '',
      profile: 'plan_1',
      disabled: false,
    });
    fakeHotspot.users.set('AA:BB:CC:DD:EE:02', {
      username: 'AA:BB:CC:DD:EE:02',
      password: '',
      profile: 'plan_1',
      disabled: false,
    });

    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: targetUserId,
        routerId: router.id,
        sessionToken: tok1,
        status: 'ACTIVE',
        macAddress: 'aa:bb:cc:dd:ee:01',
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: targetUserId,
        routerId: router.id,
        sessionToken: tok2,
        status: 'ACTIVE',
        macAddress: 'aa:bb:cc:dd:ee:02',
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: targetUserId,
        sessionToken: tokExp,
        status: 'EXPIRED',
        macAddress: 'aa:bb:cc:dd:ee:03',
      },
    });

    const res = await fetch(`${baseUrl}/users/${targetUserId}/terminate-sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.terminatedCount, 2);
    assert.equal(fakeHotspot.users.has('AA:BB:CC:DD:EE:01'), false);
    assert.equal(fakeHotspot.users.has('AA:BB:CC:DD:EE:02'), false);

    const sessionsRes = await fetch(`${baseUrl}/users/${targetUserId}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sessionsRes.status, 200);
    const sessionsBody = (await sessionsRes.json()) as any;
    assert.equal(sessionsBody.data.find((s: any) => s.sessionToken === tok1)?.status, 'TERMINATED');
    assert.equal(sessionsBody.data.find((s: any) => s.sessionToken === tok2)?.status, 'TERMINATED');
    assert.equal(sessionsBody.data.find((s: any) => s.sessionToken === tokExp)?.status, 'EXPIRED');
  });

  test('POST /api/admin/users/:id/toggle-active flips isActive from true to false and vice versa', async () => {
    const res1 = await fetch(`${baseUrl}/users/${targetUserId}/toggle-active`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.equal(body1.success, true);
    assert.equal(body1.isActive, false);

    const userInDb1 = await prisma.user.findUnique({ where: { id: targetUserId } });
    assert.equal(userInDb1?.isActive, false);

    const res2 = await fetch(`${baseUrl}/users/${targetUserId}/toggle-active`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as any;
    assert.equal(body2.success, true);
    assert.equal(body2.isActive, true);

    const userInDb2 = await prisma.user.findUnique({ where: { id: targetUserId } });
    assert.equal(userInDb2?.isActive, true);
  });

  test('GET /api/admin/users/:id/sessions returns session history with plan name, start time, status, duration', async () => {
    const opId = (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!;
    const plan = await prisma.plan.create({
      data: {
        operatorId: opId,
        name: 'Super 1hr Plan',
        price: 50,
        duration: 1,
        dataLimit: '1GB',
        speedLimit: '5Mbps',
      },
    });

    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: targetUserId,
        planId: plan.id,
        sessionToken: `token_hist_${Date.now()}`,
        status: 'TERMINATED',
        startTime: new Date('2026-01-01T10:00:00Z'),
        endTime: new Date('2026-01-01T11:00:00Z'),
      },
    });

    const res = await fetch(`${baseUrl}/users/${targetUserId}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
    assert.ok(body.data.length >= 1);
    const foundSession = body.data.find((s: any) => s.plan?.name === 'Super 1hr Plan');
    assert.ok(foundSession);
    assert.equal(foundSession.status, 'TERMINATED');
    assert.equal(foundSession.plan.name, 'Super 1hr Plan');
    assert.equal(foundSession.plan.duration, 1);
  });

  test('GET /api/admin/users/:id/mac-bindings returns all MAC addresses associated with user', async () => {
    const res = await fetch(`${baseUrl}/users/${targetUserId}/mac-bindings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data));
    const macs = body.data.map((item: any) => (typeof item === 'string' ? item : item.macAddress));
    assert.ok(macs.includes('aa:bb:cc:dd:ee:01'));
    assert.ok(macs.includes('aa:bb:cc:dd:ee:02'));
    assert.ok(macs.includes('aa:bb:cc:dd:ee:03'));
  });

  test('GET /api/admin/users/:id/mac-bindings returns 404 when user does not exist', async () => {
    const res = await fetch(`${baseUrl}/users/missing-user-id/mac-bindings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 404);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.equal(body.error, 'User not found');
  });

  test('GET /api/admin/users/:id/mac-bindings deduplicates mixed-format MACs across sessions and payments and retains latest lastSeen and metadata', async () => {
    const opId = (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!;
    const macTestUser = await prisma.user.create({
      data: {
        operatorId: opId,
        phone: `+254733${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const plan = await prisma.plan.create({
      data: {
        operatorId: opId,
        name: 'MAC Test Plan',
        price: 100,
        duration: 24,
        dataLimit: '2GB',
        speedLimit: '10Mbps',
      },
    });

    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: macTestUser.id,
        planId: plan.id,
        sessionToken: `tok_mac_old_${Date.now()}`,
        macAddress: 'AA-BB-CC-DD-EE-44',
        ipAddress: '10.10.0.1',
        routerId: 'router-alpha',
        startTime: new Date('2026-05-01T08:00:00Z'),
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: macTestUser.id,
        planId: plan.id,
        sessionToken: `tok_mac_new_${Date.now()}`,
        macAddress: 'aa:bb:cc:dd:ee:44',
        ipAddress: '10.10.0.2',
        routerId: 'router-beta',
        startTime: new Date('2026-05-01T10:00:00Z'),
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opId,
        userId: macTestUser.id,
        planId: plan.id,
        amount: 100,
        macAddress: 'AABB.CCDD.EE44',
        createdAt: new Date('2026-05-01T12:00:00Z'),
      },
    });

    const res = await fetch(`${baseUrl}/users/${macTestUser.id}/mac-bindings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].macAddress, 'aa:bb:cc:dd:ee:44');
    assert.equal(body.data[0].lastSeen, '2026-05-01T12:00:00.000Z');
    assert.equal(body.data[0].ipAddress, '10.10.0.2');
    assert.equal(body.data[0].routerId, 'router-beta');
  });

  test('GET /api/admin/users?page=1&limit=10 returns 200 and user list when user has active session', async () => {
    await prisma.session.create({
      data: {
        operatorId: (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!,
        userId: targetUserId,
        sessionToken: `token_active_for_get_users_${Date.now()}`,
        status: 'ACTIVE',
        macAddress: 'aa:bb:cc:dd:ee:99',
      },
    });

    const res = await fetch(`${baseUrl}/users?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200, `Expected 200 but got ${res.status}`);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data.users));
    assert.ok(body.data.users.length > 0);
  });

  test('GET /api/admin/users supports search by phone/email, pagination metadata, and session/payment counts', async () => {
    const opId = (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!;
    const plan = await prisma.plan.create({
      data: { operatorId: opId, name: 'Search Plan', price: 30, duration: 1, dataLimit: '1GB', speedLimit: '5Mbps' },
    });
    const searchable = await prisma.user.create({
      data: {
        operatorId: opId,
        phone: '+254799555001',
        email: 'findme@majal.test',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: searchable.id,
        planId: plan.id,
        sessionToken: `search_active_${Date.now()}`,
        status: 'ACTIVE',
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: searchable.id,
        planId: plan.id,
        sessionToken: `search_hist_${Date.now()}`,
        status: 'EXPIRED',
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opId,
        userId: searchable.id,
        planId: plan.id,
        amount: 30,
        status: 'COMPLETED',
      },
    });

    const byEmail = await fetch(`${baseUrl}/users?search=findme@&page=1&limit=5`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(byEmail.status, 200);
    const body = (await byEmail.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.users.length, 1);
    assert.equal(body.data.users[0].id, searchable.id);
    assert.equal(body.data.users[0].sessions.length, 1);
    assert.deepEqual(body.data.users[0]._count, { sessions: 2, payments: 1 });
    assert.deepEqual(body.data.pagination, { page: 1, limit: 5, total: 1, pages: 1 });

    const byPhone = await fetch(`${baseUrl}/users?search=799555001`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(byPhone.status, 200);
    const byPhoneBody = (await byPhone.json()) as any;
    assert.equal(byPhoneBody.data.users.length, 1);
    assert.equal(byPhoneBody.data.users[0].id, searchable.id);
  });

  test('GET sessions, POST terminate-sessions, and POST toggle-active return 404 for missing user', async () => {
    const missingId = 'non-existent-user-id';
    const endpoints = [
      { url: `${baseUrl}/users/${missingId}/sessions`, method: 'GET' },
      { url: `${baseUrl}/users/${missingId}/terminate-sessions`, method: 'POST' },
      { url: `${baseUrl}/users/${missingId}/toggle-active`, method: 'POST' },
    ];

    for (const ep of endpoints) {
      const res = await fetch(ep.url, {
        method: ep.method,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 404, `Expected 404 for ${ep.method} ${ep.url}`);
      const body = (await res.json()) as any;
      assert.equal(body.success, false);
      assert.equal(body.error, 'User not found');
    }
  });

  test('POST /api/admin/users/:id/toggle-active kill-switch terminates active sessions on deactivation and preserves history on reactivation', async () => {
    const opId = (await prisma.user.findUnique({ where: { id: targetUserId } }))!.operatorId!;
    const router = await prisma.router.create({
      data: {
        operatorId: opId,
        name: 'Killswitch Router',
        location: 'Hall C',
        host: '10.250.0.32',
        username: 'admin',
        password: 'pw',
      },
    });
    const user = await prisma.user.create({
      data: {
        operatorId: opId,
        phone: '+254788123456',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const activeToken = `killswitch_active_${Date.now()}`;
    const expiredToken = `killswitch_expired_${Date.now()}`;
    fakeHotspot.users.set(activeToken, {
      username: activeToken,
      password: activeToken,
      profile: 'plan_1',
      disabled: false,
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: user.id,
        routerId: router.id,
        sessionToken: activeToken,
        status: 'ACTIVE',
      },
    });
    await prisma.session.create({
      data: {
        operatorId: opId,
        userId: user.id,
        sessionToken: expiredToken,
        status: 'EXPIRED',
      },
    });

    const deactivateRes = await fetch(`${baseUrl}/users/${user.id}/toggle-active`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(deactivateRes.status, 200);
    const deactivateBody = (await deactivateRes.json()) as any;
    assert.equal(deactivateBody.success, true);
    assert.equal(deactivateBody.isActive, false);
    assert.equal(deactivateBody.data.isActive, false);
    assert.equal(fakeHotspot.users.has(activeToken), false);

    const afterDeactivateRes = await fetch(`${baseUrl}/users/${user.id}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const afterDeactivateBody = (await afterDeactivateRes.json()) as any;
    assert.equal(afterDeactivateBody.data.find((s: any) => s.sessionToken === activeToken)?.status, 'TERMINATED');
    assert.equal(afterDeactivateBody.data.find((s: any) => s.sessionToken === expiredToken)?.status, 'EXPIRED');

    const reactivateRes = await fetch(`${baseUrl}/users/${user.id}/toggle-active`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reactivateRes.status, 200);
    const reactivateBody = (await reactivateRes.json()) as any;
    assert.equal(reactivateBody.success, true);
    assert.equal(reactivateBody.isActive, true);

    const afterReactivateRes = await fetch(`${baseUrl}/users/${user.id}/sessions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const afterReactivateBody = (await afterReactivateRes.json()) as any;
    assert.equal(afterReactivateBody.data.find((s: any) => s.sessionToken === activeToken)?.status, 'TERMINATED');
    assert.equal(afterReactivateBody.data.find((s: any) => s.sessionToken === expiredToken)?.status, 'EXPIRED');
  });
});
