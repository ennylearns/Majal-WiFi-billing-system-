import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { FakeLogoStorage } from '../../services/logoStorage';

describe('Admin Settings Routes - /api/admin/settings', () => {
  let prisma: MockPrismaClient;
  let fakeLogoStorage: FakeLogoStorage;
  let server: http.Server;
  let baseUrl: string;
  let opAToken: string;
  let opBToken: string;
  let opAId: string;
  let opBId: string;
  const originalEnv = { ...process.env };
  const JWT_SECRET = 'test_jwt_secret_for_settings';

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    fakeLogoStorage = new FakeLogoStorage();

    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use(express.urlencoded({ extended: true }));
    app.use('/api/admin', createAdminRouter({ prisma, logoStorage: fakeLogoStorage }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/admin`;

    const opA = await prisma.operator.create({
      data: {
        name: 'Alpha WiFi',
        slug: 'alpha-wifi',
        supportPhone: '+2348011111111',
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
      },
    });
    opAId = opA.id;

    const opB = await prisma.operator.create({
      data: {
        name: 'Beta Net',
        slug: 'beta-net',
        supportPhone: '+2348022222222',
        freeTrialEnabled: false,
        freeTrialDurationMinutes: 15,
      },
    });
    opBId = opB.id;

    const userA = await prisma.user.create({
      data: {
        operatorId: opAId,
        phone: '+2348011111111',
        email: 'alpha@example.com',
        role: 'OPERATOR',
        isActive: true,
      },
    });

    const userB = await prisma.user.create({
      data: {
        operatorId: opBId,
        phone: '+2348022222222',
        email: 'beta@example.com',
        role: 'OPERATOR',
        isActive: true,
      },
    });

    opAToken = jwt.sign({ userId: userA.id, role: 'OPERATOR', operatorId: opAId }, JWT_SECRET);
    opBToken = jwt.sign({ userId: userB.id, role: 'OPERATOR', operatorId: opBId }, JWT_SECRET);
  });

  after(async () => {
    process.env = originalEnv;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    fakeLogoStorage.reset();
  });

  test('GET /api/admin/settings returns current operator branding and trial settings', async () => {
    const res = await fetch(`${baseUrl}/settings`, {
      headers: { Authorization: `Bearer ${opAToken}` },
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.id, opAId);
    assert.equal(body.data.name, 'Alpha WiFi');
    assert.equal(body.data.slug, 'alpha-wifi');
    assert.equal(body.data.supportPhone, '+2348011111111');
    assert.equal(body.data.logoUrl, null);
    assert.equal(body.data.freeTrialEnabled, true);
    assert.equal(body.data.freeTrialDurationMinutes, 10);
  });

  test('PUT /api/admin/settings updates operator settings without leaking to other operators', async () => {
    const res = await fetch(`${baseUrl}/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({
        name: 'Alpha Fiber',
        supportPhone: '+2348099999999',
        freeTrialEnabled: false,
        freeTrialDurationMinutes: 20,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.name, 'Alpha Fiber');
    assert.equal(body.data.slug, 'alpha-wifi');
    assert.equal(body.data.supportPhone, '+2348099999999');
    assert.equal(body.data.freeTrialEnabled, false);
    assert.equal(body.data.freeTrialDurationMinutes, 20);

    const opBRes = await fetch(`${baseUrl}/settings`, {
      headers: { Authorization: `Bearer ${opBToken}` },
    });
    const opBBody = (await opBRes.json()) as any;
    assert.equal(opBBody.data.name, 'Beta Net');
    assert.equal(opBBody.data.freeTrialDurationMinutes, 15);
  });

  test('PUT /api/admin/settings rejects invalid freeTrialDurationMinutes and empty name', async () => {
    const badDuration = await fetch(`${baseUrl}/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({ freeTrialDurationMinutes: 0 }),
    });
    assert.equal(badDuration.status, 400);

    const emptyName = await fetch(`${baseUrl}/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({ name: '   ' }),
    });
    assert.equal(emptyName.status, 400);
  });

  test('POST /api/admin/settings/logo uploads valid image via LogoStorage and persists logoUrl', async () => {
    const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

    const res = await fetch(`${baseUrl}/settings/logo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({
        dataUrl: `data:image/png;base64,${pngBase64}`,
        filename: 'alpha-logo.png',
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.match(body.data.logoUrl, /operator-logos\/.*\/logo-1\.png$/);
    assert.equal(fakeLogoStorage.uploads.length, 1);
    assert.equal(fakeLogoStorage.uploads[0].operatorId, opAId);
    assert.equal(fakeLogoStorage.uploads[0].mimeType, 'image/png');

    const getRes = await fetch(`${baseUrl}/settings`, {
      headers: { Authorization: `Bearer ${opAToken}` },
    });
    const getBody = (await getRes.json()) as any;
    assert.equal(getBody.data.logoUrl, body.data.logoUrl);
  });

  test('POST /api/admin/settings/logo rejects unsupported MIME type and files over 500KB', async () => {
    const gifRes = await fetch(`${baseUrl}/settings/logo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({
        mimeType: 'image/gif',
        data: Buffer.from('GIF89a').toString('base64'),
      }),
    });
    assert.equal(gifRes.status, 400);
    assert.equal(fakeLogoStorage.uploads.length, 0);

    const oversizedBuffer = Buffer.alloc(500 * 1024 + 1, 0x41);
    const bigRes = await fetch(`${baseUrl}/settings/logo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opAToken}`,
      },
      body: JSON.stringify({
        mimeType: 'image/png',
        data: oversizedBuffer.toString('base64'),
      }),
    });
    assert.equal(bigRes.status, 400);
    assert.equal(fakeLogoStorage.uploads.length, 0);
  });
});
