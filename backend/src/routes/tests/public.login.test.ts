import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { UserAuthService } from '../../services/userAuthService';
import { createPublicRouter } from '../public';
import { createAuthRouter } from '../auth';

describe('Public Customer Login - POST /api/public/login', () => {
  const TEST_SECRET = 'public_login_shared_jwt_secret';
  const TEST_EXPIRES_IN = '3h';
  let prisma: MockPrismaClient;
  let userAuthService: UserAuthService;
  let server: http.Server;
  let baseUrl: string;
  let originalJwtSecret: string | undefined;
  let originalJwtExpiresIn: string | undefined;

  before(async () => {
    originalJwtSecret = process.env.JWT_SECRET;
    originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;
    prisma = createMockPrisma();
    userAuthService = new UserAuthService(prisma, undefined, {
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: TEST_EXPIRES_IN,
    });

    const app = express();
    app.use(express.json());
    app.use('/api/public', createPublicRouter({ prisma, userAuthService }));
    app.use('/api/auth', createAuthRouter({ userAuthService }));

    app.use(
      '/api/public-prisma-only',
      createPublicRouter({ prisma })
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api`;
  });

  beforeEach(() => {
    prisma._reset();
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    if (originalJwtExpiresIn === undefined) {
      delete process.env.JWT_EXPIRES_IN;
    } else {
      process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
    }
  });

  after(async () => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    if (originalJwtExpiresIn === undefined) {
      delete process.env.JWT_EXPIRES_IN;
    } else {
      process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('authenticates active CUSTOMER and returns backward-compatible user shape and shared JWT expiry', async () => {
    const customer = await prisma.user.create({
      data: {
        phone: '+254712345678',
        email: 'customer@majal.test',
        firstName: 'Amina',
        lastName: 'Ochieng',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const adminPasswordHash = await bcrypt.hash('adminpass123', 4);
    await prisma.user.create({
      data: {
        email: 'admin@majal.test',
        phone: '+254700000001',
        password: adminPasswordHash,
        role: 'ADMIN',
        isActive: true,
      },
    });

    const customerRes = await fetch(`${baseUrl}/public/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254712345678' }),
    });

    assert.equal(customerRes.status, 200);
    const customerBody = (await customerRes.json()) as any;
    assert.deepEqual(customerBody.data.user, {
      id: customer.id,
      phone: '+254712345678',
      email: 'customer@majal.test',
      firstName: 'Amina',
      lastName: 'Ochieng',
    });
    assert.equal(customerBody.success, true);
    assert.equal(typeof customerBody.data.token, 'string');

    const customerClaims = jwt.verify(customerBody.data.token, TEST_SECRET) as jwt.JwtPayload;
    assert.equal(customerClaims.userId, customer.id);
    assert.equal(customerClaims.exp! - customerClaims.iat!, 10800);

    const adminRes = await fetch(`${baseUrl}/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@majal.test', password: 'adminpass123' }),
    });
    assert.equal(adminRes.status, 200);
    const adminBody = (await adminRes.json()) as any;
    const adminClaims = jwt.verify(adminBody.data.token, TEST_SECRET) as jwt.JwtPayload;
    assert.equal(adminClaims.exp! - adminClaims.iat!, customerClaims.exp! - customerClaims.iat!);
  });

  test('returns 400 when phone number is missing or invalid', async () => {
    const res = await fetch(`${baseUrl}/public/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: 'invalid' }),
    });

    assert.equal(res.status, 400);
    const body = (await res.json()) as any;
    assert.equal(body.success, false);
    assert.ok(Array.isArray(body.errors));
  });

  test('returns 401 for unknown phone number', async () => {
    const res = await fetch(`${baseUrl}/public/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254799000000' }),
    });

    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), {
      success: false,
      error: 'User not found or inactive',
    });
  });

  test('returns 401 for inactive CUSTOMER', async () => {
    await prisma.user.create({
      data: {
        phone: '+254711223344',
        role: 'CUSTOMER',
        isActive: false,
      },
    });

    const res = await fetch(`${baseUrl}/public/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254711223344' }),
    });

    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), {
      success: false,
      error: 'User not found or inactive',
    });
  });

  test('returns 401 for ADMIN, SUPER_ADMIN, TECHNICIAN, and SUPPORT accounts', async () => {
    const restrictedPhones = [
      { phone: '+254701000001', role: 'ADMIN' },
      { phone: '+254701000002', role: 'SUPER_ADMIN' },
      { phone: '+254701000003', role: 'TECHNICIAN' },
      { phone: '+254701000004', role: 'SUPPORT' },
    ];

    for (const account of restrictedPhones) {
      await prisma.user.create({
        data: {
          phone: account.phone,
          role: account.role,
          isActive: true,
        },
      });

      const res = await fetch(`${baseUrl}/public/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: account.phone }),
      });

      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), {
        success: false,
        error: 'User not found or inactive',
      });
    }
  });

  test('defaults to UserAuthService(prisma) when only prisma is injected into createPublicRouter', async () => {
    process.env.JWT_SECRET = 'prisma_fallback_secret';
    process.env.JWT_EXPIRES_IN = '1h';

    const customer = await prisma.user.create({
      data: {
        phone: '+254722334455',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    await prisma.user.create({
      data: {
        phone: '+254722334456',
        role: 'ADMIN',
        isActive: true,
      },
    });

    const okRes = await fetch(`${baseUrl}/public-prisma-only/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254722334455' }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as any;
    const decoded = jwt.verify(okBody.data.token, 'prisma_fallback_secret') as jwt.JwtPayload;
    assert.equal(decoded.userId, customer.id);
    assert.equal(decoded.exp! - decoded.iat!, 3600);

    const adminRes = await fetch(`${baseUrl}/public-prisma-only/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254722334456' }),
    });
    assert.equal(adminRes.status, 401);
  });

  test('returns 500 when JWT_SECRET is unconfigured on fallback router', async () => {
    delete process.env.JWT_SECRET;

    await prisma.user.create({
      data: {
        phone: '+254733445566',
        role: 'CUSTOMER',
        isActive: true,
      },
    });

    const res = await fetch(`${baseUrl}/public-prisma-only/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+254733445566' }),
    });

    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), {
      success: false,
      error: 'Login failed',
    });
  });
});
