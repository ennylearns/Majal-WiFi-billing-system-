import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createAdminRouter } from '../admin';
import { createPublicRouter } from '../public';
import { RouterService } from '../../services/routerService';
import { FakeHotspot } from '../../services/hotspotClient';
import { FakeWireguard } from '../../services/wireguardClient';
import { signProvisioningToken } from '../../services/provisioningScriptService';

describe('Admin Router Endpoints - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let fakeWireguard: FakeWireguard;
  let server: http.Server;
  let baseUrl: string;
  let publicBaseUrl: string;
  let adminToken: string;
  let customerToken: string;
  let adminUserId: string;
  let customerUserId: string;
  const originalEnv = { ...process.env };
  const JWT_SECRET = 'test_jwt_secret_for_admin_tests';

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    fakeWireguard = new FakeWireguard();
    const routerService = new RouterService(prisma, fakeWireguard, () => fakeHotspot, undefined, {
      jwtSecret: JWT_SECRET,
    });

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use('/api/admin', createAdminRouter({ prisma, routerService }));
    app.use('/api/public', createPublicRouter({ prisma, routerService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/admin`;
    publicBaseUrl = `http://127.0.0.1:${port}/api/public`;

    const adminUser = await prisma.user.create({
      data: {
        phone: `+254700${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'ADMIN',
        isActive: true
      }
    });
    adminUserId = adminUser.id;
    adminToken = jwt.sign({ userId: adminUser.id }, JWT_SECRET);

    const customerUser = await prisma.user.create({
      data: {
        phone: `+254711${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'CUSTOMER',
        isActive: true
      }
    });
    customerUserId = customerUser.id;
    customerToken = jwt.sign({ userId: customerUser.id }, JWT_SECRET);
  });

  after(async () => {
    process.env = originalEnv;
    await prisma.user.deleteMany({
      where: { id: { in: [adminUserId, customerUserId] } }
    });
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/routers`);
    assert.equal(res.status, 401);
  });

  test('rejects non-admin requests with 403', async () => {
    const res = await fetch(`${baseUrl}/routers`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(res.status, 403);
  });

  test('GET /api/admin/routers returns list of all router records', async () => {
    const routerA = await prisma.router.create({
      data: {
        name: 'Test Router 1',
        location: 'Branch A',
        host: '192.168.10.1',
        port: 8728,
        username: 'admin',
        password: 'password'
      }
    });

    try {
      const res = await fetch(`${baseUrl}/routers`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, true);
      assert.ok(Array.isArray(json.data));
      const found = json.data.find((r: any) => r.id === routerA.id);
      assert.ok(found);
      assert.equal(found.name, 'Test Router 1');
    } finally {
      await prisma.router.delete({ where: { id: routerA.id } });
    }
  });

  test('GET /api/admin/routers distinguishes pending, unconfigured, online, offline, and inactive lifecycle states', async () => {
    fakeWireguard.clear();
    const recentHandshake = new Date();
    const staleHandshake = new Date(Date.now() - 10 * 60_000);

    const pendingRouter = await prisma.router.create({
      data: {
        name: 'Lifecycle Pending',
        location: 'Zone 1',
        host: '10.250.0.101',
        port: 8728,
        username: 'admin',
        password: 'pw',
        wgPublicKey: 'pk-lifecycle-pending=',
        isActive: true,
        configuredAt: null,
      },
    });
    const unconfiguredRouter = await prisma.router.create({
      data: {
        name: 'Lifecycle Unconfigured',
        location: 'Zone 2',
        host: '10.250.0.102',
        port: 8728,
        username: 'admin',
        password: 'pw',
        wgPublicKey: 'pk-lifecycle-unconfigured=',
        isActive: true,
        configuredAt: null,
      },
    });
    const onlineRouter = await prisma.router.create({
      data: {
        name: 'Lifecycle Online',
        location: 'Zone 3',
        host: '10.250.0.103',
        port: 8728,
        username: 'admin',
        password: 'pw',
        wgPublicKey: 'pk-lifecycle-online=',
        isActive: true,
        configuredAt: new Date(),
      },
    });
    const offlineRouter = await prisma.router.create({
      data: {
        name: 'Lifecycle Offline',
        location: 'Zone 4',
        host: '10.250.0.104',
        port: 8728,
        username: 'admin',
        password: 'pw',
        wgPublicKey: 'pk-lifecycle-offline=',
        isActive: true,
        configuredAt: new Date(),
      },
    });
    const inactiveRouter = await prisma.router.create({
      data: {
        name: 'Lifecycle Inactive',
        location: 'Zone 5',
        host: '10.250.0.105',
        port: 8728,
        username: 'admin',
        password: 'pw',
        wgPublicKey: 'pk-lifecycle-inactive=',
        isActive: false,
        configuredAt: new Date(),
      },
    });

    fakeWireguard.setHandshake('pk-lifecycle-pending=', null);
    fakeWireguard.setHandshake('pk-lifecycle-unconfigured=', recentHandshake);
    fakeWireguard.setHandshake('pk-lifecycle-online=', recentHandshake);
    fakeWireguard.setHandshake('pk-lifecycle-offline=', staleHandshake);
    fakeWireguard.setHandshake('pk-lifecycle-inactive=', recentHandshake);

    try {
      const res = await fetch(`${baseUrl}/routers`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      const json = (await res.json()) as any;
      assert.equal(json.success, true);

      const byId = new Map<string, any>(json.data.map((r: any) => [r.id, r]));
      assert.equal(byId.get(pendingRouter.id)?.provisioningStatus, 'pending');
      assert.equal(byId.get(pendingRouter.id)?.tunnelConnected, false);
      assert.equal(byId.get(unconfiguredRouter.id)?.provisioningStatus, 'unconfigured');
      assert.equal(byId.get(unconfiguredRouter.id)?.tunnelConnected, true);
      assert.equal(byId.get(onlineRouter.id)?.provisioningStatus, 'online');
      assert.equal(byId.get(onlineRouter.id)?.tunnelConnected, true);
      assert.equal(byId.get(offlineRouter.id)?.provisioningStatus, 'offline');
      assert.equal(byId.get(offlineRouter.id)?.tunnelConnected, false);
      assert.equal(byId.get(inactiveRouter.id)?.provisioningStatus, 'inactive');
      assert.equal(byId.get(inactiveRouter.id)?.tunnelConnected, false);
    } finally {
      await prisma.router.deleteMany({
        where: {
          id: {
            in: [
              pendingRouter.id,
              unconfiguredRouter.id,
              onlineRouter.id,
              offlineRouter.id,
              inactiveRouter.id,
            ],
          },
        },
      });
    }
  });

  test('POST /api/admin/routers returns 400 when required fields are missing', async () => {
    const res = await fetch(`${baseUrl}/routers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ location: 'Missing name field' })
    });
    assert.equal(res.status, 400);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.ok(json.errors && json.errors.length > 0);
  });

  test('POST /api/admin/routers auto-generates WireGuard keys, tunnel IP, host, and credentials', async () => {
    fakeWireguard.clear();
    const res = await fetch(`${baseUrl}/routers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ name: 'Branch New Router', location: 'Downtown Office' })
    });

    assert.equal(res.status, 201);
    const json = await res.json() as any;
    assert.equal(json.success, true);
    assert.equal(json.data.name, 'Branch New Router');
    assert.equal(json.data.location, 'Downtown Office');
    assert.equal(json.data.isActive, true);
    assert.ok(json.data.id);

    assert.ok(json.data.wgPublicKey, 'wgPublicKey should be set');
    assert.ok(json.data.wgPrivateKey, 'wgPrivateKey should be set');
    assert.ok(json.data.wgTunnelIp, 'wgTunnelIp should be set');
    assert.equal(json.data.host, json.data.wgTunnelIp, 'host should equal tunnelIp');

    assert.ok(json.data.username, 'username should be auto-generated');
    assert.ok(json.data.password, 'password should be auto-generated');

    const registeredPeer = fakeWireguard.getPeer(json.data.wgPublicKey);
    assert.ok(registeredPeer);
    assert.equal(registeredPeer.publicKey, json.data.wgPublicKey);
    assert.equal(registeredPeer.tunnelIp, json.data.wgTunnelIp);

    await prisma.router.delete({ where: { id: json.data.id } });
  });

  test('POST /api/admin/routers uses supplied username and password when provided', async () => {
    fakeWireguard.clear();
    const res = await fetch(`${baseUrl}/routers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        name: 'Custom Creds Router',
        location: 'HQ',
        username: 'my_admin',
        password: 'my_secret'
      })
    });

    assert.equal(res.status, 201);
    const json = await res.json() as any;
    assert.equal(json.data.username, 'my_admin');
    assert.equal(json.data.password, 'my_secret');

    await prisma.router.delete({ where: { id: json.data.id } });
  });

  test('PUT /api/admin/routers/:id returns 404 when router not found', async () => {
    const res = await fetch(`${baseUrl}/routers/non-existent-router-id`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ name: 'Updated Name' })
    });

    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('PUT /api/admin/routers/:id updates any subset of router fields and returns updated record', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Initial Name',
        location: 'Initial Loc',
        host: '10.10.10.1',
        port: 8728,
        username: 'admin',
        password: 'pass'
      }
    });

    try {
      const updates = {
        name: 'Renamed Router',
        port: 9000,
        isActive: false
      };

      const res = await fetch(`${baseUrl}/routers/${router.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify(updates)
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, true);
      assert.equal(json.data.id, router.id);
      assert.equal(json.data.name, 'Renamed Router');
      assert.equal(json.data.port, 9000);
      assert.equal(json.data.isActive, false);
      assert.equal(json.data.location, 'Initial Loc');
    } finally {
      await prisma.router.delete({ where: { id: router.id } }).catch(() => {});
    }
  });

  test('DELETE /api/admin/routers/:id returns 404 when router not found', async () => {
    const res = await fetch(`${baseUrl}/routers/non-existent-router-id`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${adminToken}`
      }
    });

    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('DELETE /api/admin/routers/:id hard-deletes the router and unregisters WireGuard peer when no active sessions reference it', async () => {
    fakeWireguard.clear();
    const createRes = await fetch(`${baseUrl}/routers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Deletable Router', location: 'Branch C' })
    });
    const createJson = await createRes.json() as any;
    const routerId = createJson.data.id;
    const routerPubKey = createJson.data.wgPublicKey;

    assert.ok(fakeWireguard.getPeer(routerPubKey));

    const res = await fetch(`${baseUrl}/routers/${routerId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });

    assert.equal(res.status, 200);
    const json = await res.json() as any;
    assert.equal(json.success, true);
    assert.equal(json.message, 'Router deleted successfully');

    const found = await prisma.router.findUnique({ where: { id: routerId } });
    assert.equal(found, null);

    assert.equal(fakeWireguard.getPeer(routerPubKey), undefined);
  });

  test('DELETE /api/admin/routers/:id soft-deletes the router when active sessions reference it', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Router with Active Session',
        location: 'Branch D',
        host: '10.30.40.1',
        port: 8728,
        username: 'admin',
        password: 'password',
        isActive: true
      }
    });

    const plan =
      (await prisma.plan.findFirst({ where: { isActive: true } })) ??
      (await prisma.plan.create({
        data: {
          name: 'Test Plan',
          price: 20,
          duration: 1,
          dataLimit: '1GB',
          speedLimit: '10Mbps',
          routerId: router.id,
        },
      }));

    const session = await prisma.session.create({
      data: {
        userId: customerUserId,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'test_token_' + Date.now(),
        status: 'ACTIVE'
      }
    });

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, true);

      const found = await prisma.router.findUnique({ where: { id: router.id } });
      assert.ok(found);
      assert.equal(found.isActive, false);
    } finally {
      await prisma.session.delete({ where: { id: session.id } });
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/test-connection returns 404 when router not found', async () => {
    const res = await fetch(`${baseUrl}/routers/non-existent-router-id/test-connection`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`
      }
    });

    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('POST /api/admin/routers/:id/test-connection returns { success: true } on successful connection', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Reachable Router',
        location: 'HQ',
        host: '10.0.0.100',
        port: 8728,
        username: 'admin',
        password: 'password'
      }
    });

    fakeHotspot.reset();

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/test-connection`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, true);
      assert.equal(fakeHotspot.connectCount, 1);
      assert.equal(fakeHotspot.disconnectCount, 1);
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/test-connection returns { success: false, error: ... } on connection failure', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Unreachable Router',
        location: 'Remote Site',
        host: '10.0.0.200',
        port: 8728,
        username: 'admin',
        password: 'wrongpassword'
      }
    });

    fakeHotspot.reset();
    fakeHotspot.setConnectError(new Error('Connection refused / timeout'));

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/test-connection`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, false);
      assert.ok(json.error && json.error.includes('Connection refused'));
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/admin/routers/:id/provision-script returns 404 when router not found', async () => {
    const res = await fetch(`${baseUrl}/routers/non-existent-id/provision-script`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('GET /api/admin/routers/:id/provision-script returns generated RouterOS script as JSON by default', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Provisioned Router',
        location: 'West Branch',
        host: '10.250.0.8',
        port: 8728,
        username: 'router_west',
        password: 'password_west',
        wgPrivateKey: 'test_priv_key==',
        wgPublicKey: 'test_pub_key==',
        wgTunnelIp: '10.250.0.8'
      }
    });

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/provision-script`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type')?.includes('application/json'));
      const json = await res.json() as any;
      assert.equal(json.success, true);
      assert.ok(json.data && json.data.script);
      assert.ok(json.data.script.includes('/system/identity set name="Provisioned Router"'));
      assert.ok(json.data.script.includes('10.250.0.8/24'));
      assert.ok(json.data.script.includes('router_west'));
      assert.equal(json.script, json.data.script);
      assert.ok(json.oneLiner);
      assert.equal(json.oneLiner, json.data.oneLiner);
      assert.ok(json.oneLiner.includes('/tool fetch mode=https check-certificate=no url="'));
      assert.ok(json.oneLiner.includes('/api/public/provision/'));
      assert.ok(json.oneLiner.includes('dst-path=majal-provision.rsc;:delay 2s;/import majal-provision.rsc'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/admin/routers/:id/provision-script uses apiDomain for oneLiner when configured', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Domain OneLiner Router',
        location: 'East Branch',
        host: '10.250.0.9',
        port: 8728,
        username: 'router_east',
        password: 'password_east',
        wgTunnelIp: '10.250.0.9'
      }
    });

    const domainRouterService = new RouterService(
      prisma,
      fakeWireguard,
      () => fakeHotspot,
      undefined,
      { jwtSecret: JWT_SECRET, apiDomain: 'mvisp.tech' }
    );
    const domainApp = express();
    domainApp.use(express.json());
    domainApp.use('/api/admin', createAdminRouter({ prisma, routerService: domainRouterService }));
    const domainServer = http.createServer(domainApp);
    await new Promise<void>((resolve) => {
      domainServer.listen(0, () => resolve());
    });
    const domainPort = (domainServer.address() as AddressInfo).port;

    try {
      const res = await fetch(
        `http://127.0.0.1:${domainPort}/api/admin/routers/${router.id}/provision-script`,
        {
          headers: { Authorization: `Bearer ${adminToken}` }
        }
      );
      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.ok(
        json.oneLiner.startsWith(
          '/tool fetch mode=https check-certificate=no url="https://mvisp.tech/api/public/provision/'
        )
      );
      assert.ok(json.oneLiner.endsWith('dst-path=majal-provision.rsc;:delay 2s;/import majal-provision.rsc'));
    } finally {
      await new Promise<void>((resolve) => {
        domainServer.close(() => resolve());
      });
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/public/provision/:token returns 200 text/plain with script and self-cleanup command', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Public Provision Router',
        location: 'North Branch',
        host: '10.250.0.40',
        port: 8728,
        username: 'router_north',
        password: 'password_north',
        wgTunnelIp: '10.250.0.40'
      }
    });

    try {
      const token = signProvisioningToken(router.id, JWT_SECRET);
      const res = await fetch(`${publicBaseUrl}/provision/${token}`);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type')?.includes('text/plain'));
      const text = await res.text();
      assert.ok(text.includes('/system/identity set name="Public Provision Router"'));
      assert.ok(text.endsWith('\n/file remove [find name="majal-provision.rsc"]\n'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/public/provision/:token returns 401 for invalid or wrong-purpose token', async () => {
    const invalidRes = await fetch(`${publicBaseUrl}/provision/not-a-valid-jwt`);
    assert.equal(invalidRes.status, 401);
    const invalidJson = await invalidRes.json() as any;
    assert.deepEqual(invalidJson, {
      success: false,
      error: 'Invalid or expired provisioning token'
    });

    const wrongPurposeToken = jwt.sign(
      { routerId: 'some-router-id', purpose: 'other' },
      JWT_SECRET,
      { expiresIn: '30m' }
    );
    const wrongRes = await fetch(`${publicBaseUrl}/provision/${wrongPurposeToken}`);
    assert.equal(wrongRes.status, 401);
    const wrongJson = await wrongRes.json() as any;
    assert.deepEqual(wrongJson, {
      success: false,
      error: 'Invalid or expired provisioning token'
    });
  });

  test('GET /api/public/provision/:token returns 404 when router is missing or deleted', async () => {
    const token = signProvisioningToken('deleted-router-id', JWT_SECRET);
    const res = await fetch(`${publicBaseUrl}/provision/${token}`);
    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('GET /api/admin/routers/:id/provision-script returns plain text when Accept header is text/plain', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Plain Text Accept Router',
        location: 'Branch T',
        host: '10.250.0.31',
        port: 8728,
        username: 'admin',
        password: 'password',
        wgTunnelIp: '10.250.0.31',
      },
    });

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/provision-script`, {
        headers: {
          Authorization: `Bearer ${adminToken}`,
          Accept: 'text/plain',
        },
      });

      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type')?.includes('text/plain'));
      const text = await res.text();
      assert.ok(
        text.includes(
          '# Majal WiFi Billing System - RouterOS v7 Provisioning Script'
        )
      );
      assert.ok(text.includes('Plain Text Accept Router'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/admin/routers/:id/provision-script returns plain text when query param format=text', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Plain Text Query Router',
        location: 'Branch Q',
        host: '10.250.0.32',
        port: 8728,
        username: 'admin',
        password: 'password',
        wgTunnelIp: '10.250.0.32',
      },
    });

    try {
      const res = await fetch(
        `${baseUrl}/routers/${router.id}/provision-script?format=text`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      assert.equal(res.status, 200);
      assert.ok(res.headers.get('content-type')?.includes('text/plain'));
      const text = await res.text();
      assert.ok(
        text.includes(
          '# Majal WiFi Billing System - RouterOS v7 Provisioning Script'
        )
      );
      assert.ok(text.includes('Plain Text Query Router'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/test-connection returns status tunnel_offline when WireGuard handshake is missing', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Offline WG Router',
        location: 'Remote',
        host: '10.250.0.15',
        port: 8728,
        username: 'admin',
        password: 'password',
        wgPublicKey: 'offline_pub_key_123'
      }
    });

    fakeWireguard.setHandshake('offline_pub_key_123', null);

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/test-connection`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, false);
      assert.equal(json.status, 'tunnel_offline');
      assert.ok(json.error.includes('tunnel'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/test-connection returns status auth_failed when API reports authentication error', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Bad Auth Router',
        location: 'HQ',
        host: '10.250.0.16',
        port: 8728,
        username: 'admin',
        password: 'badpassword',
        wgPublicKey: 'bad_auth_pub_key'
      }
    });

    fakeWireguard.setHandshake('bad_auth_pub_key', new Date());

    fakeHotspot.reset();
    fakeHotspot.setConnectError(new Error('cannot log in: invalid user name or password'));

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/test-connection`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, false);
      assert.equal(json.status, 'auth_failed');
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/admin/routers/:id/status returns 404 when router not found', async () => {
    const res = await fetch(`${baseUrl}/routers/non-existent-status-id/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    assert.equal(res.status, 404);
    const json = await res.json() as any;
    assert.equal(json.success, false);
    assert.equal(json.error, 'Router not found');
  });

  test('GET /api/admin/routers/:id/status returns active user count and user list', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Status Test Router',
        location: 'Branch S',
        host: '10.250.0.22',
        port: 8728,
        username: 'admin',
        password: 'password',
      },
    });

    fakeHotspot.reset();
    fakeHotspot.seedActiveSession({
      sessionId: '*A',
      username: 'john_doe',
      ipAddress: '192.168.88.25',
      macAddress: '00:11:22:33:44:55',
      bytesIn: 5242880,
      bytesOut: 10485760,
      uptime: '2h15m',
    });

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      assert.equal(res.status, 200);
      const json = await res.json() as any;
      assert.equal(json.success, true);
      assert.equal(json.data.activeUsers, 1);
      assert.equal(json.data.users.length, 1);
      assert.equal(json.data.users[0].username, 'john_doe');
      assert.equal(json.data.users[0].ipAddress, '192.168.88.25');
      assert.equal(json.data.users[0].macAddress, '00:11:22:33:44:55');
      assert.equal(json.data.users[0].bytesIn, 5242880);
      assert.equal(json.data.users[0].bytesOut, 10485760);
      assert.equal(json.data.users[0].uptime, '2h15m');
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('GET /api/admin/routers/:id/interfaces returns 404 when router missing and live interfaces when present', async () => {
    const missingRes = await fetch(`${baseUrl}/routers/non-existent-id/interfaces`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(missingRes.status, 404);

    const router = await prisma.router.create({
      data: {
        name: 'Interfaces Router',
        location: 'HQ',
        host: '10.250.0.50',
        port: 8728,
        username: 'admin',
        password: 'password',
      },
    });

    fakeHotspot.reset();
    fakeHotspot.seedInterfaces([
      { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
      { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
      { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
    ]);

    try {
      const res = await fetch(`${baseUrl}/routers/${router.id}/interfaces`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      const json = (await res.json()) as any;
      assert.equal(json.success, true);
      assert.deepEqual(json.data, [
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
        { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
      ]);
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/configure-hotspot validates ports/WAN, runs idempotent hotspot build, and persists config', async () => {
    const missingRes = await fetch(`${baseUrl}/routers/non-existent-id/configure-hotspot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ ports: ['ether2'], antiShare: false }),
    });
    assert.equal(missingRes.status, 404);

    const router = await prisma.router.create({
      data: {
        name: 'Stage2 Router',
        location: 'Westgate',
        host: '10.250.0.51',
        port: 8728,
        username: 'admin',
        password: 'password',
      },
    });

    fakeHotspot.reset();
    fakeHotspot.seedInterfaces([
      { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
      { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
      { name: 'ether3', type: 'ether', running: true, isWan: false, currentBridge: null },
      { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: null },
    ]);

    try {
      const emptyRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: [], antiShare: false }),
      });
      assert.equal(emptyRes.status, 400);

      const wanRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: ['ether1', 'ether2'], antiShare: true }),
      });
      assert.equal(wanRes.status, 400);
      const wanJson = (await wanRes.json()) as any;
      assert.equal(wanJson.success, false);
      assert.match(wanJson.error, /WAN/i);

      const unknownRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: ['ether99'], antiShare: false }),
      });
      assert.equal(unknownRes.status, 400);

      const okRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: ['ether2', 'wlan1'], antiShare: true }),
      });
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as any;
      assert.equal(okJson.success, true);
      assert.deepEqual(okJson.data.hotspotPorts, ['ether2', 'wlan1']);
      assert.equal(okJson.data.antiShare, true);
      assert.ok(okJson.data.configuredAt);

      assert.equal(fakeHotspot.hotspotState?.bridgeName, 'bridge-majal-hotspot');
      assert.equal(fakeHotspot.hotspotState?.subnet, '10.5.50.0/24');
      assert.deepEqual(fakeHotspot.hotspotState?.ports, ['ether2', 'wlan1']);
      assert.equal(fakeHotspot.hotspotState?.antiShareMangleRule, true);
      assert.equal(fakeHotspot.hotspotState?.sharedUsers, '1');
      assert.ok(fakeHotspot.hotspotState?.loginHtml?.includes(`routerId=${router.id}`));

      const rerunRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: ['wlan1'], antiShare: false }),
      });
      assert.equal(rerunRes.status, 200);
      const rerunJson = (await rerunRes.json()) as any;
      assert.deepEqual(rerunJson.data.hotspotPorts, ['wlan1']);
      assert.equal(rerunJson.data.antiShare, false);
      assert.equal(fakeHotspot.hotspotState?.antiShareMangleRule, false);
      assert.deepEqual(fakeHotspot.hotspotState?.ports, ['wlan1']);

      const saved = await prisma.router.findUnique({ where: { id: router.id } });
      assert.deepEqual(saved?.hotspotPorts, ['wlan1']);
      assert.equal(saved?.antiShare, false);
      assert.ok(saved?.configuredAt);
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('POST /api/admin/routers/:id/readiness and /test return 404 when missing, all 5 checks when ready, and per-check failure states', async () => {
    const missingRes = await fetch(`${baseUrl}/routers/non-existent-id/readiness`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(missingRes.status, 404);

    const router = await prisma.router.create({
      data: {
        name: 'Readiness Router',
        location: 'Westgate',
        host: '10.250.0.52',
        port: 8728,
        username: 'admin',
        password: 'password',
        wgPublicKey: 'readiness_pub_key=',
      },
    });

    fakeHotspot.reset();
    fakeHotspot.setSystemResource('hAP ax^3', '7.17.1 (stable)');
    fakeHotspot.seedInterfaces([
      { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
      { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
      { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: null },
    ]);

    try {
      fakeWireguard.setHandshake('readiness_pub_key=', null);
      const wgFailRes = await fetch(`${baseUrl}/routers/${router.id}/readiness`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(wgFailRes.status, 200);
      const wgFailJson = (await wgFailRes.json()) as any;
      assert.equal(wgFailJson.success, false);
      assert.equal(wgFailJson.ready, false);
      assert.equal(wgFailJson.status, 'tunnel_offline');
      assert.equal(wgFailJson.checks.tunnel.passed, false);
      assert.equal(wgFailJson.checks.api.passed, false);

      fakeWireguard.setHandshake('readiness_pub_key=', new Date());
      fakeHotspot.setConnectError(new Error('cannot log in: invalid user name or password'));
      const authFailRes = await fetch(`${baseUrl}/routers/${router.id}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(authFailRes.status, 200);
      const authFailJson = (await authFailRes.json()) as any;
      assert.equal(authFailJson.success, false);
      assert.equal(authFailJson.status, 'auth_failed');
      assert.equal(authFailJson.checks.tunnel.passed, true);
      assert.equal(authFailJson.checks.api.passed, false);

      fakeHotspot.setConnectError(null);
      const unconfiguredRes = await fetch(`${baseUrl}/routers/${router.id}/readiness`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(unconfiguredRes.status, 200);
      const unconfiguredJson = (await unconfiguredRes.json()) as any;
      assert.equal(unconfiguredJson.success, false);
      assert.equal(unconfiguredJson.ready, false);
      assert.equal(unconfiguredJson.status, 'unconfigured');
      assert.equal(unconfiguredJson.boardModel, 'hAP ax^3');
      assert.equal(unconfiguredJson.routerOsVersion, '7.17.1 (stable)');
      assert.equal(unconfiguredJson.checks.tunnel.passed, true);
      assert.equal(unconfiguredJson.checks.api.passed, true);
      assert.equal(unconfiguredJson.checks.hotspot.passed, false);
      assert.equal(unconfiguredJson.checks.redirect.passed, false);
      assert.equal(unconfiguredJson.checks.loginPage.passed, false);

      const cfgRes = await fetch(`${baseUrl}/routers/${router.id}/configure-hotspot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ports: ['ether2', 'wlan1'], antiShare: true }),
      });
      assert.equal(cfgRes.status, 200);

      const readyRes = await fetch(`${baseUrl}/routers/${router.id}/readiness`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(readyRes.status, 200);
      const readyJson = (await readyRes.json()) as any;
      assert.equal(readyJson.success, true);
      assert.equal(readyJson.ready, true);
      assert.equal(readyJson.status, 'online');
      assert.equal(readyJson.boardModel, 'hAP ax^3');
      assert.equal(readyJson.routerOsVersion, '7.17.1 (stable)');
      assert.equal(readyJson.checks.tunnel.passed, true);
      assert.equal(readyJson.checks.api.passed, true);
      assert.equal(readyJson.checks.api.boardModel, 'hAP ax^3');
      assert.equal(readyJson.checks.api.routerOsVersion, '7.17.1 (stable)');
      assert.equal(readyJson.checks.hotspot.passed, true);
      assert.equal(readyJson.checks.redirect.passed, true);
      assert.equal(readyJson.checks.loginPage.passed, true);

      const aliasTestRes = await fetch(`${baseUrl}/routers/${router.id}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(aliasTestRes.status, 200);
      const aliasTestJson = (await aliasTestRes.json()) as any;
      assert.equal(aliasTestJson.success, true);
      assert.equal(aliasTestJson.ready, true);
      assert.equal(aliasTestJson.status, 'online');
    } finally {
      fakeHotspot.reset();
      await prisma.router.delete({ where: { id: router.id } });
    }
  });
});

describe('Provisioning Routes with FakeWireguard and Injected Config', () => {
  let prisma: MockPrismaClient;
  let fakeWireguard: FakeWireguard;
  let server: http.Server;
  let adminBaseUrl: string;
  let publicBaseUrl: string;
  let adminToken: string;
  const AUTH_SECRET = 'auth_secret_for_injected_prov_tests';
  const PROVISION_SECRET = 'injected_provisioning_jwt_secret';
  const originalJwtSecret = process.env.JWT_SECRET;

  before(async () => {
    process.env.JWT_SECRET = AUTH_SECRET;
    prisma = createMockPrisma();
    fakeWireguard = new FakeWireguard({
      subnet: '10.88.0.0/24',
      serverEndpoint: 'vpn.injected.majal.test:51822',
      serverPublicKey: 'injectedRouteServerPubKey=',
    });

    const routerService = new RouterService(
      prisma,
      fakeWireguard,
      undefined,
      undefined,
      {
        jwtSecret: PROVISION_SECRET,
        portalDomain: 'portal.injected.majal.test',
        apiDomain: 'api.injected.majal.test',
      }
    );

    const app = express();
    app.use(express.json());
    app.use('/api/admin', createAdminRouter({ prisma, routerService }));
    app.use('/api/public', createPublicRouter({ prisma, routerService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;
    publicBaseUrl = `http://127.0.0.1:${port}/api/public`;

    const adminUser = await prisma.user.create({
      data: {
        phone: '+254700999888',
        role: 'ADMIN',
        isActive: true,
      },
    });
    adminToken = jwt.sign({ userId: adminUser.id }, AUTH_SECRET);
  });

  after(async () => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  test('creates bundle with injected config and redeems token repeatedly with self-cleaning suffix', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Injected Flow Router',
        location: 'West',
        host: '10.88.0.2',
        port: 8728,
        username: 'api_injected_flow',
        password: 'injected_flow_password',
        wgPrivateKey: 'injected_flow_priv_key=',
        wgPublicKey: 'injected_flow_pub_key=',
        wgTunnelIp: '10.88.0.2',
        isActive: true,
      },
    });

    try {
      const bundleRes = await fetch(`${adminBaseUrl}/routers/${router.id}/provision-script`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(bundleRes.status, 200);
      const bundleJson = (await bundleRes.json()) as any;
      assert.equal(bundleJson.success, true);
      assert.ok(bundleJson.script.includes('endpoint-address="vpn.injected.majal.test"'));
      assert.ok(bundleJson.script.includes('endpoint-port=51822'));
      assert.ok(bundleJson.script.includes('public-key="injectedRouteServerPubKey="'));
      assert.ok(!bundleJson.script.includes('/ip/hotspot'));
      assert.ok(!bundleJson.script.includes('login.html'));
      assert.ok(!bundleJson.script.includes('/file remove [find name="majal-provision.rsc"]'));
      assert.ok(
        bundleJson.oneLiner.startsWith(
          '/tool fetch mode=https check-certificate=no url="https://api.injected.majal.test/api/public/provision/'
        )
      );

      const match = bundleJson.oneLiner.match(/\/api\/public\/provision\/([^"]+)"/);
      assert.ok(match && match[1]);
      const token = match[1];

      const firstRedeem = await fetch(`${publicBaseUrl}/provision/${token}`);
      assert.equal(firstRedeem.status, 200);
      assert.ok(firstRedeem.headers.get('content-type')?.includes('text/plain'));
      const firstScript = await firstRedeem.text();
      assert.ok(firstScript.includes('/system/identity set name="Injected Flow Router"'));
      assert.ok(firstScript.includes('public-key="injectedRouteServerPubKey="'));
      assert.ok(firstScript.endsWith('\n/file remove [find name="majal-provision.rsc"]\n'));

      const retryRedeem = await fetch(`${publicBaseUrl}/provision/${token}`);
      assert.equal(retryRedeem.status, 200);
      const retryScript = await retryRedeem.text();
      assert.ok(retryScript.includes('/system/identity set name="Injected Flow Router"'));
      assert.ok(retryScript.endsWith('\n/file remove [find name="majal-provision.rsc"]\n'));
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });

  test('rejects public provisioning redemption for inactive router with 403', async () => {
    const router = await prisma.router.create({
      data: {
        name: 'Inactive Provision Router',
        location: 'South',
        host: '10.88.0.3',
        port: 8728,
        username: 'api_inactive_secret_user',
        password: 'inactive_super_secret_password',
        wgPrivateKey: 'inactive_super_secret_priv_key=',
        wgPublicKey: 'inactive_pub_key=',
        wgTunnelIp: '10.88.0.3',
        isActive: true,
      },
    });

    try {
      const bundleRes = await fetch(`${adminBaseUrl}/routers/${router.id}/provision-script`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const bundleJson = (await bundleRes.json()) as any;
      const match = bundleJson.oneLiner.match(/\/api\/public\/provision\/([^"]+)"/);
      assert.ok(match && match[1]);
      const token = match[1];

      await prisma.router.update({
        where: { id: router.id },
        data: { isActive: false },
      });

      const redeemRes = await fetch(`${publicBaseUrl}/provision/${token}`);
      assert.equal(redeemRes.status, 403);
      const redeemBody = await redeemRes.text();
      assert.ok(!redeemBody.includes('inactive_super_secret_password'));
      assert.ok(!redeemBody.includes('inactive_super_secret_priv_key='));
      const redeemJson = JSON.parse(redeemBody);
      assert.deepEqual(redeemJson, {
        success: false,
        error: 'Router is inactive',
      });
    } finally {
      await prisma.router.delete({ where: { id: router.id } });
    }
  });
});


