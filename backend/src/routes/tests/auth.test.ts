import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { UserAuthService } from '../../services/userAuthService';
import { createAuthenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { createAuthRouter } from '../auth';

describe('Auth Router & Middleware - Integration Tests', () => {
  const TEST_SECRET = 'auth_route_integration_secret';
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
    app.use('/api/auth', createAuthRouter({ userAuthService }));

    app.get(
      '/api/protected/service-admin',
      createAuthenticateToken(userAuthService),
      requireRole(['ADMIN', 'SUPER_ADMIN']),
      (req: AuthRequest, res) => {
        res.json({ success: true, user: req.user });
      }
    );

    app.get(
      '/api/protected/prisma-compat',
      createAuthenticateToken(prisma),
      requireRole(['ADMIN', 'SUPER_ADMIN']),
      (req: AuthRequest, res) => {
        res.json({ success: true, user: req.user });
      }
    );

    app.get(
      '/api/protected/unconfigured',
      createAuthenticateToken(new UserAuthService(prisma, undefined, { jwtSecret: '' })),
      (req: AuthRequest, res) => {
        res.json({ success: true, user: req.user });
      }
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
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  describe('POST /api/auth/admin/login', () => {
    test('returns 400 validation errors for invalid email or short password', async () => {
      const res = await fetch(`${baseUrl}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: '123' }),
      });

      assert.equal(res.status, 400);
      const body = (await res.json()) as any;
      assert.equal(body.success, false);
      assert.ok(Array.isArray(body.errors));
      assert.equal(body.errors.length, 2);
    });

    test('returns 200 with user summary and verifiable JWT for active ADMIN', async () => {
      const passwordHash = await bcrypt.hash('adminpass123', 4);
      const admin = await prisma.user.create({
        data: {
          email: 'admin@majal.test',
          phone: '+254700100001',
          password: passwordHash,
          firstName: 'Sam',
          lastName: 'Admin',
          role: 'ADMIN',
          isActive: true,
        },
      });

      const res = await fetch(`${baseUrl}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@majal.test', password: 'adminpass123' }),
      });

      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.success, true);
      assert.deepEqual(body.data.user, {
        id: admin.id,
        email: 'admin@majal.test',
        firstName: 'Sam',
        lastName: 'Admin',
        role: 'ADMIN',
      });
      assert.equal(typeof body.data.token, 'string');
      const decoded = jwt.verify(body.data.token, TEST_SECRET) as jwt.JwtPayload;
      assert.equal(decoded.userId, admin.id);
    });

    test('returns 401 Invalid credentials for deactivated admin user', async () => {
      const passwordHash = await bcrypt.hash('adminpass123', 4);
      await prisma.user.create({
        data: {
          email: 'inactive-admin@majal.test',
          phone: '+254700100002',
          password: passwordHash,
          role: 'ADMIN',
          isActive: false,
        },
      });

      const res = await fetch(`${baseUrl}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'inactive-admin@majal.test', password: 'adminpass123' }),
      });

      assert.equal(res.status, 401);
      const body = (await res.json()) as any;
      assert.deepEqual(body, { success: false, error: 'Invalid credentials' });
    });

    test('returns 401 Invalid credentials for non-admin user or wrong password', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      await prisma.user.create({
        data: {
          email: 'customer@majal.test',
          phone: '+254700100003',
          password: passwordHash,
          role: 'CUSTOMER',
          isActive: true,
        },
      });
      await prisma.user.create({
        data: {
          email: 'admin@majal.test',
          phone: '+254700100004',
          password: passwordHash,
          role: 'SUPER_ADMIN',
          isActive: true,
        },
      });

      const nonAdminRes = await fetch(`${baseUrl}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'customer@majal.test', password: 'secret123' }),
      });
      assert.equal(nonAdminRes.status, 401);
      assert.deepEqual(await nonAdminRes.json(), { success: false, error: 'Invalid credentials' });

      const wrongPassRes = await fetch(`${baseUrl}/auth/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@majal.test', password: 'wrongpassword' }),
      });
      assert.equal(wrongPassRes.status, 401);
      assert.deepEqual(await wrongPassRes.json(), { success: false, error: 'Invalid credentials' });
    });
  });

  describe('Auth Middleware (createAuthenticateToken & requireRole)', () => {
    test('returns 401 when bearer token is missing', async () => {
      const res = await fetch(`${baseUrl}/auth/me`);
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'Access token required' });
    });

    test('returns 403 when token is invalid or expired', async () => {
      const user = await prisma.user.create({
        data: {
          phone: '+254700100005',
          role: 'ADMIN',
          isActive: true,
        },
      });

      const tamperedRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: 'Bearer not.a.valid.jwt' },
      });
      assert.equal(tamperedRes.status, 403);
      assert.deepEqual(await tamperedRes.json(), { error: 'Invalid token' });

      const expiredToken = jwt.sign({ userId: user.id }, TEST_SECRET, { expiresIn: -5 });
      const expiredRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(expiredRes.status, 403);
      assert.deepEqual(await expiredRes.json(), { error: 'Invalid token' });
    });

    test('returns 401 when token belongs to deactivated user', async () => {
      const user = await prisma.user.create({
        data: {
          phone: '+254700100006',
          role: 'ADMIN',
          isActive: false,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET);

      const res = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'Invalid or inactive user' });
    });

    test('returns 403 when authenticated user lacks required role', async () => {
      const customer = await prisma.user.create({
        data: {
          phone: '+254700100007',
          role: 'CUSTOMER',
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: customer.id }, TEST_SECRET);

      const res = await fetch(`${baseUrl}/protected/service-admin`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), { error: 'Insufficient permissions' });
    });

    test('remains backward-compatible when createAuthenticateToken is called with PrismaClient', async () => {
      const missingTokenRes = await fetch(`${baseUrl}/protected/prisma-compat`);
      assert.equal(missingTokenRes.status, 401);
      assert.deepEqual(await missingTokenRes.json(), { error: 'Access token required' });

      const envSecret = process.env.JWT_SECRET;
      if (envSecret) {
        const admin = await prisma.user.create({
          data: {
            email: 'compat@majal.test',
            phone: '+254700100008',
            role: 'ADMIN',
            isActive: true,
          },
        });
        const token = jwt.sign({ userId: admin.id }, envSecret);

        const res = await fetch(`${baseUrl}/protected/prisma-compat`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        assert.equal(res.status, 200);
        const body = (await res.json()) as any;
        assert.equal(body.success, true);
        assert.equal(body.user.id, admin.id);
      } else {
        const res = await fetch(`${baseUrl}/protected/prisma-compat`, {
          headers: { Authorization: 'Bearer some.token.value' },
        });
        assert.equal(res.status, 500);
        assert.deepEqual(await res.json(), { error: 'JWT_SECRET not configured' });
      }
    });

    test('returns 500 when JWT_SECRET is not configured in middleware', async () => {
      const res = await fetch(`${baseUrl}/protected/unconfigured`, {
        headers: { Authorization: 'Bearer some.token.value' },
      });

      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: 'JWT_SECRET not configured' });
    });
  });

  describe('GET /api/auth/me & PUT /api/auth/profile', () => {
    test('GET /api/auth/me returns current user profile', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'me@majal.test',
          phone: '+254700100009',
          firstName: 'Maya',
          lastName: 'Angelou',
          role: 'ADMIN',
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET);

      const res = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.success, true);
      assert.equal(body.data.id, user.id);
      assert.equal(body.data.email, 'me@majal.test');
      assert.equal(body.data.phone, '+254700100009');
      assert.equal(body.data.firstName, 'Maya');
      assert.equal(body.data.lastName, 'Angelou');
      assert.equal(body.data.role, 'ADMIN');
      assert.ok(body.data.createdAt);
    });

    test('PUT /api/auth/profile returns 400 on invalid fields', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'valid@majal.test',
          phone: '+254700100010',
          role: 'CUSTOMER',
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET);

      const res = await fetch(`${baseUrl}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firstName: 'A',
          lastName: 'B',
          email: 'invalid-email',
        }),
      });

      assert.equal(res.status, 400);
      const body = (await res.json()) as any;
      assert.equal(body.success, false);
      assert.ok(Array.isArray(body.errors));
      assert.equal(body.errors.length, 3);
    });

    test('PUT /api/auth/profile updates profile fields and persists changes', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'before@majal.test',
          phone: '+254700100011',
          firstName: 'Before',
          lastName: 'Name',
          role: 'CUSTOMER',
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET);

      const updateRes = await fetch(`${baseUrl}/auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firstName: 'After',
          email: 'after@majal.test',
        }),
      });

      assert.equal(updateRes.status, 200);
      const updateBody = (await updateRes.json()) as any;
      assert.deepEqual(updateBody, {
        success: true,
        data: {
          id: user.id,
          email: 'after@majal.test',
          phone: '+254700100011',
          firstName: 'After',
          lastName: 'Name',
          role: 'CUSTOMER',
        },
      });

      const meRes = await fetch(`${baseUrl}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const meBody = (await meRes.json()) as any;
      assert.equal(meBody.data.firstName, 'After');
      assert.equal(meBody.data.lastName, 'Name');
      assert.equal(meBody.data.email, 'after@majal.test');
    });
  });
});
