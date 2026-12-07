import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { UserAuthService } from '../../services/userAuthService';
import { createAdminRouter } from '../admin';

describe('Admin Onboarding Checklist Endpoint (GET /api/admin/onboarding)', () => {
  const TEST_SECRET = 'onboarding_test_secret';
  let prisma: MockPrismaClient;
  let userAuthService: UserAuthService;
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    prisma = createMockPrisma();
    userAuthService = new UserAuthService(prisma, undefined, {
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: '7d',
    });

    const app = express();
    app.use(express.json());
    app.use('/api/admin', createAdminRouter({ prisma, userAuthService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/admin`;
  });

  beforeEach(() => {
    prisma._reset();
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  async function createOperatorWithToken(slug: string) {
    const op = await prisma.operator.create({
      data: { name: slug, slug },
    });
    const user = await prisma.user.create({
      data: {
        operatorId: op.id,
        email: `${slug}@isp.ng`,
        phone: `+23480000000${prisma._store.users.length}`,
        role: 'OPERATOR',
        isActive: true,
      },
    });
    const token = jwt.sign({ userId: user.id, role: 'OPERATOR', operatorId: op.id }, TEST_SECRET);
    return { op, user, token };
  }

  test('rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/onboarding`);
    assert.equal(res.status, 401);
  });

  test('tracks gatewayConfigured, routerProvisioned, planCreated, and completed scoped by operatorId', async () => {
    const { op: opA, token: tokenA } = await createOperatorWithToken('alpha-wifi');
    const { op: opB } = await createOperatorWithToken('beta-wifi');

    await prisma.operator.update({
      where: { id: opB.id },
      data: { activePaymentProvider: 'PAYSTACK', encryptedPaymentConfig: 'enc_b' },
    });
    const routerB = await prisma.router.create({
      data: {
        operatorId: opB.id,
        name: 'B Router',
        location: 'Lagos',
        host: '10.250.0.2',
        username: 'majal',
        password: 'pw',
        isActive: true,
        configuredAt: new Date(),
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opB.id,
        routerId: routerB.id,
        name: 'B Plan',
        price: 500,
        duration: 24,
        dataLimit: 'Unlimited',
        speedLimit: '10Mbps',
        isActive: true,
      },
    });

    const res1 = await fetch(`${baseUrl}/onboarding`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.deepEqual(body1.data, {
      gatewayConfigured: false,
      routerProvisioned: false,
      planCreated: false,
      completed: false,
      operatorSlug: 'alpha-wifi',
    });

    await prisma.operator.update({
      where: { id: opA.id },
      data: { activePaymentProvider: 'PAYSTACK', encryptedPaymentConfig: 'enc_a' },
    });
    await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: 'A Router Unprovisioned',
        location: 'Abuja',
        host: '10.250.0.3',
        username: 'majal',
        password: 'pw',
        isActive: true,
        configuredAt: null,
      },
    });

    const res2 = await fetch(`${baseUrl}/onboarding`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const body2 = (await res2.json()) as any;
    assert.deepEqual(body2.data, {
      gatewayConfigured: true,
      routerProvisioned: false,
      planCreated: false,
      completed: false,
      operatorSlug: 'alpha-wifi',
    });

    const routerA = await prisma.router.create({
      data: {
        operatorId: opA.id,
        name: 'A Router Provisioned',
        location: 'Abuja',
        host: '10.250.0.4',
        username: 'majal',
        password: 'pw',
        isActive: true,
        configuredAt: new Date(),
      },
    });
    await prisma.plan.create({
      data: {
        operatorId: opA.id,
        routerId: routerA.id,
        name: 'A Plan',
        price: 1000,
        duration: 24,
        dataLimit: 'Unlimited',
        speedLimit: '20Mbps',
        isActive: true,
      },
    });

    const res3 = await fetch(`${baseUrl}/onboarding`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const body3 = (await res3.json()) as any;
    assert.deepEqual(body3.data, {
      gatewayConfigured: true,
      routerProvisioned: true,
      planCreated: true,
      completed: true,
      operatorSlug: 'alpha-wifi',
    });
  });
});
