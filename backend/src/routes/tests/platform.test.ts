import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createPlatformRouter } from '../platform';
import { SubscriptionService } from '../../services/subscriptionService';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Platform Admin Operators API - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let baseUrl: string;
  const nowMs = new Date('2026-06-01T00:00:00.000Z').getTime();
  const JWT_SECRET = 'test_jwt_secret_platform';
  const originalEnv = { ...process.env };

  let platformAdminToken: string;
  let operatorToken: string;
  let customerToken: string;
  let opAlphaId: string;
  let opBetaId: string;

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    const clock = { now: () => new Date(nowMs) };
    const subscriptionService = new SubscriptionService(prisma, { clock });

    const app = express();
    app.use(express.json());
    app.use('/api/platform', createPlatformRouter({ prisma, subscriptionService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;

    const opAlpha = await prisma.operator.create({
      data: {
        name: 'Alpha WiFi',
        slug: 'alpha-wifi',
        billingExempt: false,
        maxRouters: 5,
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: new Date(nowMs + 15 * DAY_MS),
      },
    });
    opAlphaId = opAlpha.id;

    const opBeta = await prisma.operator.create({
      data: {
        name: 'Beta Hotspot',
        slug: 'beta-hotspot',
        billingExempt: true,
        maxRouters: 10,
        subscriptionStatus: 'TRIAL',
        trialEndsAt: new Date(nowMs + 5 * DAY_MS),
      },
    });
    opBetaId = opBeta.id;

    const platformAdmin = await prisma.user.create({
      data: {
        operatorId: null,
        email: 'root@majalhq.com',
        phone: '+2348000000001',
        role: 'PLATFORM_ADMIN',
        isActive: true,
      },
    });
    platformAdminToken = jwt.sign(
      { userId: platformAdmin.id, role: 'PLATFORM_ADMIN', operatorId: null },
      JWT_SECRET
    );

    const operatorUser = await prisma.user.create({
      data: {
        operatorId: opAlphaId,
        email: 'owner@alpha.ng',
        phone: '+2348000000002',
        role: 'OPERATOR',
        isActive: true,
      },
    });
    operatorToken = jwt.sign(
      { userId: operatorUser.id, role: 'OPERATOR', operatorId: opAlphaId },
      JWT_SECRET
    );

    const customerUser = await prisma.user.create({
      data: {
        operatorId: opAlphaId,
        phone: '+2348000000003',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    customerToken = jwt.sign(
      { userId: customerUser.id, role: 'CUSTOMER', operatorId: opAlphaId },
      JWT_SECRET
    );

    await prisma.router.create({
      data: {
        operatorId: opAlphaId,
        name: 'Alpha R1',
        location: 'Lagos',
        host: '10.250.0.2',
        username: 'admin',
        password: 'secret',
      },
    });
    await prisma.router.create({
      data: {
        operatorId: opAlphaId,
        name: 'Alpha R2',
        location: 'Abuja',
        host: '10.250.0.3',
        username: 'admin',
        password: 'secret',
      },
    });

    const plan = await prisma.plan.create({
      data: {
        operatorId: opAlphaId,
        name: 'Daily 1GB',
        price: 500,
        duration: 1440,
        dataLimit: '1GB',
        speedLimit: '10Mbps',
      },
    });

    await prisma.payment.create({
      data: {
        operatorId: opAlphaId,
        userId: customerUser.id,
        planId: plan.id,
        amount: 500,
        status: 'COMPLETED',
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opAlphaId,
        userId: customerUser.id,
        planId: plan.id,
        amount: 1500,
        status: 'COMPLETED',
      },
    });
    await prisma.payment.create({
      data: {
        operatorId: opAlphaId,
        userId: customerUser.id,
        planId: plan.id,
        amount: 9999,
        status: 'PENDING',
      },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    process.env = originalEnv;
  });

  test('rejects unauthenticated with 401 and OPERATOR/CUSTOMER tokens with 403 on /api/platform/*', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/platform/operators`);
    assert.equal(unauthRes.status, 401);

    const opRes = await fetch(`${baseUrl}/api/platform/operators`, {
      headers: { Authorization: `Bearer ${operatorToken}` },
    });
    assert.equal(opRes.status, 403);

    const custRes = await fetch(`${baseUrl}/api/platform/operators`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(custRes.status, 403);

    const opActionRes = await fetch(
      `${baseUrl}/api/platform/operators/${opAlphaId}/billing-exempt`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${operatorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ billingExempt: true }),
      }
    );
    assert.equal(opActionRes.status, 403);
  });

  test('GET /api/platform/operators returns all operators with routerCount, subscription status/expiry, and settled payment volume', async () => {
    const res = await fetch(`${baseUrl}/api/platform/operators`, {
      headers: { Authorization: `Bearer ${platformAdminToken}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.length, 2);

    const alpha = body.data.find((o: any) => o.id === opAlphaId);
    assert.ok(alpha);
    assert.equal(alpha.name, 'Alpha WiFi');
    assert.equal(alpha.slug, 'alpha-wifi');
    assert.equal(alpha.billingExempt, false);
    assert.equal(alpha.maxRouters, 5);
    assert.equal(alpha.routerCount, 2);
    assert.equal(alpha.totalPaymentVolume, 2000);
    assert.equal(alpha.subscriptionStatus, 'ACTIVE');
    assert.ok(alpha.expiryDate);

    const beta = body.data.find((o: any) => o.id === opBetaId);
    assert.ok(beta);
    assert.equal(beta.billingExempt, true);
    assert.equal(beta.subscriptionStatus, 'EXEMPT');
    assert.equal(beta.routerCount, 0);
    assert.equal(beta.totalPaymentVolume, 0);
  });

  test('PATCH /api/platform/operators/:id/billing-exempt toggles billingExempt and returns 404 for unknown operator', async () => {
    const missingRes = await fetch(
      `${baseUrl}/api/platform/operators/non-existent-id/billing-exempt`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${platformAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ billingExempt: true }),
      }
    );
    assert.equal(missingRes.status, 404);

    const res = await fetch(`${baseUrl}/api/platform/operators/${opAlphaId}/billing-exempt`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${platformAdminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ billingExempt: true }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.billingExempt, true);
    assert.equal(body.data.subscriptionStatus, 'EXEMPT');

    const revertRes = await fetch(`${baseUrl}/api/platform/operators/${opAlphaId}/billing-exempt`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${platformAdminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ billingExempt: false }),
    });
    assert.equal(revertRes.status, 200);
    const revertBody = (await revertRes.json()) as any;
    assert.equal(revertBody.data.billingExempt, false);
    assert.equal(revertBody.data.subscriptionStatus, 'ACTIVE');
  });

  test('POST /api/platform/operators/:id/grant-days validates days and extends subscription expiry', async () => {
    const invalidRes = await fetch(
      `${baseUrl}/api/platform/operators/${opAlphaId}/grant-days`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${platformAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ days: 0 }),
      }
    );
    assert.equal(invalidRes.status, 400);

    const res = await fetch(`${baseUrl}/api/platform/operators/${opAlphaId}/grant-days`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${platformAdminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ days: 30 }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.subscriptionStatus, 'ACTIVE');
    const expectedExpiry = nowMs + (15 + 30) * DAY_MS;
    assert.equal(new Date(body.data.subscriptionExpiresAt).getTime(), expectedExpiry);
  });

  test('PATCH /api/platform/operators/:id/max-routers validates cap and updates maxRouters', async () => {
    const invalidRes = await fetch(
      `${baseUrl}/api/platform/operators/${opAlphaId}/max-routers`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${platformAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ maxRouters: 0 }),
      }
    );
    assert.equal(invalidRes.status, 400);

    const res = await fetch(`${baseUrl}/api/platform/operators/${opAlphaId}/max-routers`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${platformAdminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ maxRouters: 15 }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.maxRouters, 15);
  });

  test('POST /api/platform/operators/:id/suspend and unsuspend immediately update operator status', async () => {
    const suspendRes = await fetch(
      `${baseUrl}/api/platform/operators/${opAlphaId}/suspend`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${platformAdminToken}` },
      }
    );
    assert.equal(suspendRes.status, 200);
    const suspendBody = (await suspendRes.json()) as any;
    assert.equal(suspendBody.data.subscriptionStatus, 'SUSPENDED');

    const unsuspendRes = await fetch(
      `${baseUrl}/api/platform/operators/${opAlphaId}/unsuspend`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${platformAdminToken}` },
      }
    );
    assert.equal(unsuspendRes.status, 200);
    const unsuspendBody = (await unsuspendRes.json()) as any;
    assert.equal(unsuspendBody.data.subscriptionStatus, 'ACTIVE');
  });
});
