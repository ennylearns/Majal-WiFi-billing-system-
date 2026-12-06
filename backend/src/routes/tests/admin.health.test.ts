import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { HealthService } from '../../services/healthService';
import { FakeWireguard } from '../../services/wireguardClient';

describe('Admin Health Endpoint (GET /api/admin/health)', () => {
  let prisma: MockPrismaClient;
  let fakeWireguard: FakeWireguard;
  let healthService: HealthService;
  let server: http.Server;
  let adminBaseUrl: string;
  let adminToken: string;
  let customerToken: string;
  let adminUserId: string;
  let customerUserId: string;
  const originalEnv = { ...process.env };
  const JWT_SECRET = 'test_jwt_secret_for_health_tests';

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.BACHS_API_KEY = 'sk_sandbox_mock_bachs_key';

    prisma = createMockPrisma();
    fakeWireguard = new FakeWireguard();
    healthService = new HealthService(prisma, fakeWireguard);

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use('/api/admin', createAdminRouter({ prisma, healthService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;

    const adminUser = await prisma.user.create({
      data: {
        phone: `+254700${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'PLATFORM_ADMIN',
        isActive: true,
      },
    });
    adminUserId = adminUser.id;
    adminToken = jwt.sign({ userId: adminUser.id }, JWT_SECRET);

    const customerUser = await prisma.user.create({
      data: {
        phone: `+254711${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    customerUserId = customerUser.id;
    customerToken = jwt.sign({ userId: customerUser.id }, JWT_SECRET);
  });

  after(async () => {
    process.env = originalEnv;
    healthService.setPrisma(prisma);
    fakeWireguard.clear();

    await prisma.user.deleteMany({
      where: { id: { in: [adminUserId, customerUserId] } },
    });
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    process.env.BACHS_API_KEY = 'sk_sandbox_mock_bachs_key';
    fakeWireguard.clear();
  });

  afterEach(() => {
    healthService.setPrisma(prisma);
  });

  test('rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${adminBaseUrl}/health`);
    assert.equal(res.status, 401);
  });

  test('rejects non-admin users with 403', async () => {
    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${customerToken}`,
      },
    });
    assert.equal(res.status, 403);
  });

  test('returns standard health object structure with admin auth', async () => {
    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;

    assert.ok(body.postgres);
    assert.ok(body.bachs);
    assert.ok(body.wireguard);

    assert.equal(typeof body.postgres.status, 'string');
    assert.equal(typeof body.bachs.status, 'string');
    assert.equal(typeof body.wireguard.status, 'string');
  });

  test('returns postgres.status = ok when Prisma is reachable using in-memory stub pattern', async () => {
    const inMemoryPrismaStub = {
      $queryRaw: async () => [{ 1: 1 }],
    };
    healthService.setPrisma(inMemoryPrismaStub);

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.postgres.status, 'ok');
    assert.equal(body.postgres.message, 'Connected');
  });

  test('returns postgres.status = error when Prisma throws', async () => {
    const inMemoryPrismaStub = {
      $queryRaw: async () => {
        throw new Error('Connection refused by postgres:5432');
      },
    };
    healthService.setPrisma(inMemoryPrismaStub);

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.postgres.status, 'error');
    assert.equal(body.postgres.message, 'Connection refused by postgres:5432');
  });

  test('returns bachs.status = ok when BACHS_API_KEY is set', async () => {
    process.env.BACHS_API_KEY = 'sk_live_dummy_secret';

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.bachs.status, 'ok');
    assert.equal(body.bachs.message, 'Configured');
  });

  test('returns bachs.status = error when BACHS_API_KEY is unset', async () => {
    delete process.env.BACHS_API_KEY;

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.bachs.status, 'error');
    assert.equal(body.bachs.message, 'BACHS_API_KEY is not set');
  });

  test('returns wireguard.status = ok when WireguardClient reports active interface', async () => {
    fakeWireguard.setHealth({ status: 'ok', message: 'Interface active' });

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.wireguard.status, 'ok');
    assert.equal(body.wireguard.message, 'Interface active');
  });

  test('returns wireguard.status = error when WireguardClient reports error', async () => {
    fakeWireguard.setHealth({ status: 'error', message: 'wg: command not found' });

    const res = await fetch(`${adminBaseUrl}/health`, {
      headers: {
        Authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.wireguard.status, 'error');
    assert.ok(body.wireguard.message?.includes('command not found'));
  });
});
