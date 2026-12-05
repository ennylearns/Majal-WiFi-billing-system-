import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  RouterService,
  defaultRouterService,
  DeleteRouterResult,
  ProvisioningTokenError,
  RouterInactiveError,
} from '../routerService';
import { FakeWireguard } from '../wireguardClient';
import { deriveWireguardPublicKey } from '../wireguardUtils';
import { FakeHotspot, HotspotClientFactory, HotspotCredentials } from '../hotspotClient';

describe('RouterService - Foundation, CRUD and Rollback', () => {
  let mockPrisma: any;
  let fakeWireguard: FakeWireguard;
  let service: RouterService;

  beforeEach(() => {
    mockPrisma = {
      router: {
        findMany: async () => [],
        findUnique: async () => null,
        create: async () => ({}),
        update: async () => ({}),
        delete: async () => ({}),
      },
      session: {
        count: async () => 0,
      },
    };

    fakeWireguard = new FakeWireguard({ subnet: '10.8.0.0/24' });
    service = new RouterService(mockPrisma, fakeWireguard);
  });

  test('constructor instantiates with defaults when dependencies omitted', () => {
    const defaultService = new RouterService();
    assert.ok(defaultService instanceof RouterService);
    assert.ok(defaultRouterService instanceof RouterService);
  });

  test('listRouters returns routers sorted by createdAt descending with all 5 provisioning lifecycle states', async () => {
    const recentHandshake = new Date(Date.now() - 30_000);
    const staleHandshake = new Date(Date.now() - 10 * 60_000);
    const mockRouters = [
      { id: 'r1', name: 'Online Router', isActive: true, wgPublicKey: 'pk-online', configuredAt: new Date(), createdAt: new Date() },
      { id: 'r2', name: 'Unconfigured Router', isActive: true, wgPublicKey: 'pk-unconfigured', configuredAt: null, createdAt: new Date() },
      { id: 'r3', name: 'Pending Router', isActive: true, wgPublicKey: 'pk-pending', configuredAt: null, createdAt: new Date() },
      { id: 'r4', name: 'Offline Router', isActive: true, wgPublicKey: 'pk-offline', configuredAt: new Date(), createdAt: new Date() },
      { id: 'r5', name: 'Inactive Router', isActive: false, wgPublicKey: 'pk-inactive', configuredAt: new Date(), createdAt: new Date() },
    ];
    let queryArgs: any;
    mockPrisma.router.findMany = async (args: any) => {
      queryArgs = args;
      return mockRouters;
    };

    fakeWireguard.setHandshake('pk-online', recentHandshake);
    fakeWireguard.setHandshake('pk-unconfigured', recentHandshake);
    fakeWireguard.setHandshake('pk-pending', null);
    fakeWireguard.setHandshake('pk-offline', staleHandshake);

    const result = await service.listRouters();
    assert.deepEqual(queryArgs, { orderBy: { createdAt: 'desc' } });
    assert.equal(result[0].provisioningStatus, 'online');
    assert.equal(result[0].tunnelConnected, true);
    assert.equal(result[1].provisioningStatus, 'unconfigured');
    assert.equal(result[1].tunnelConnected, true);
    assert.equal(result[1].lastHandshakeAt, recentHandshake.toISOString());
    assert.equal(result[2].provisioningStatus, 'pending');
    assert.equal(result[2].tunnelConnected, false);
    assert.equal(result[3].provisioningStatus, 'offline');
    assert.equal(result[3].lastHandshakeAt, staleHandshake.toISOString());
    assert.equal(result[4].provisioningStatus, 'inactive');
    assert.equal(result[0].portalUrl, undefined);
  });

  test('listRouters exposes normalized portalUrl when provisioningConfig.portalDomain is configured', async () => {
    mockPrisma.router.findMany = async () => [
      { id: 'r1', name: 'Portal Router', isActive: true, wgPublicKey: 'pk-1', configuredAt: new Date(), createdAt: new Date() },
    ];
    fakeWireguard.setHandshake('pk-1', new Date());

    const configuredService = new RouterService(mockPrisma, fakeWireguard, undefined, undefined, {
      portalDomain: 'https://wifi.majal.test/',
    });

    const result = await configuredService.listRouters();
    assert.equal(result[0].portalUrl, 'https://wifi.majal.test/?routerId=r1');
  });

  test('listRouters degrades gracefully when WireGuard handshake lookup fails', async () => {
    mockPrisma.router.findMany = async () => [
      { id: 'r1', name: 'Active WG Router', isActive: true, wgPublicKey: 'pk-1', createdAt: new Date() },
      { id: 'r2', name: 'Inactive Router', isActive: false, wgPublicKey: 'pk-2', createdAt: new Date() },
    ];
    fakeWireguard.setFailGetAllPeerHandshakes(new Error('wg binary missing'));

    const result = await service.listRouters();

    assert.equal(result.length, 2);
    assert.equal(result[0].provisioningStatus, 'pending');
    assert.equal(result[0].tunnelConnected, false);
    assert.equal(result[0].lastHandshakeAt, null);
    assert.equal(result[1].provisioningStatus, 'inactive');
    assert.equal(result[1].tunnelConnected, false);
  });

  test('getRouterById returns router if found', async () => {
    const mockRouter = { id: 'r1', name: 'Router 1' };
    mockPrisma.router.findUnique = async ({ where }: any) => {
      if (where.id === 'r1') return mockRouter;
      return null;
    };

    const found = await service.getRouterById('r1');
    assert.deepEqual(found, mockRouter);

    const notFound = await service.getRouterById('non-existent');
    assert.equal(notFound, null);
  });

  test('createRouter generates credentials, keypair, allocates tunnel IP, creates DB record and registers peer', async () => {
    let createdData: any;
    mockPrisma.router.findMany = async () => [{ wgTunnelIp: '10.8.0.1' }];
    mockPrisma.router.create = async ({ data }: any) => {
      createdData = data;
      return { id: 'new-router-id', ...data };
    };

    const router = await service.createRouter({
      name: 'Branch Gateway',
      location: 'Nairobi HQ',
    });

    assert.equal(router.id, 'new-router-id');
    assert.equal(createdData.name, 'Branch Gateway');
    assert.equal(createdData.location, 'Nairobi HQ');
    assert.equal(createdData.host, '10.8.0.2');
    assert.equal(createdData.port, 8728);
    assert.ok(createdData.username.startsWith('router_'));
    assert.ok(createdData.password.length >= 16);
    assert.equal(deriveWireguardPublicKey(createdData.wgPrivateKey), createdData.wgPublicKey);
    assert.equal(createdData.wgTunnelIp, '10.8.0.2');

    const registeredPeer = fakeWireguard.getPeer(createdData.wgPublicKey);
    assert.ok(registeredPeer);
    assert.equal(registeredPeer.publicKey, createdData.wgPublicKey);
    assert.equal(registeredPeer.tunnelIp, '10.8.0.2');
  });

  test('createRouter respects custom port, username, password and host when provided', async () => {
    let createdData: any;
    mockPrisma.router.findMany = async () => [];
    mockPrisma.router.create = async ({ data }: any) => {
      createdData = data;
      return { id: 'r2', ...data };
    };

    await service.createRouter({
      name: 'Custom Router',
      location: 'Site B',
      port: 9999,
      username: 'custom_user',
      password: 'custom_password',
      host: '192.168.1.100',
    });

    assert.equal(createdData.port, 9999);
    assert.equal(createdData.username, 'custom_user');
    assert.equal(createdData.password, 'custom_password');
    assert.equal(createdData.host, '192.168.1.100');
  });

  test('updateRouter throws Error if router not found', async () => {
    mockPrisma.router.findUnique = async () => null;

    await assert.rejects(
      async () => {
        await service.updateRouter('missing-id', { name: 'New Name' });
      },
      { message: 'Router not found' }
    );
  });

  test('updateRouter updates router fields and returns updated record', async () => {
    mockPrisma.router.findUnique = async () => ({
      id: 'r1',
      name: 'Old Name',
      location: 'Old Loc',
    });

    let updateArgs: any;
    mockPrisma.router.update = async (args: any) => {
      updateArgs = args;
      return { id: 'r1', ...args.data };
    };

    const updated = await service.updateRouter('r1', {
      name: 'New Name',
      location: 'New Loc',
      port: 8729,
      isActive: false,
    });

    assert.equal(updated.name, 'New Name');
    assert.equal(updated.location, 'New Loc');
    assert.equal(updated.port, 8729);
    assert.equal(updated.isActive, false);
    assert.equal(updateArgs.where.id, 'r1');
  });

  test('createRouter rolls back database record when WireGuard peer registration fails', async () => {
    let deletedId: string | null = null;
    mockPrisma.router.findMany = async () => [];
    mockPrisma.router.create = async ({ data }: any) => {
      return { id: 'created-router-123', ...data };
    };
    mockPrisma.router.delete = async ({ where }: any) => {
      deletedId = where.id;
      return { id: where.id };
    };

    fakeWireguard.setFailAddPeer('WireGuard interface error: wg set failed');

    await assert.rejects(
      async () => {
        await service.createRouter({
          name: 'Rollback Router',
          location: 'Remote Site',
        });
      },
      { message: 'WireGuard interface error: wg set failed' }
    );

    assert.equal(deletedId, 'created-router-123');
  });

  test('deleteRouter throws descriptive error when router does not exist', async () => {
    mockPrisma.router.findUnique = async () => null;

    await assert.rejects(
      async () => {
        await service.deleteRouter('ghost-id');
      },
      { message: 'Router not found: ghost-id' }
    );
  });

  test('deleteRouter deactivates router and returns outcome deactivated when active sessions exist', async () => {
    const existingRouter = {
      id: 'r-active',
      wgPublicKey: 'somePubKey=',
      isActive: true,
    };
    await fakeWireguard.addPeer('somePubKey=', '10.8.0.2');
    mockPrisma.router.findUnique = async () => existingRouter;
    mockPrisma.session.count = async () => 2;

    let updatedData: any;
    const deactivatedRouter = { ...existingRouter, isActive: false };
    mockPrisma.router.update = async ({ data }: any) => {
      updatedData = data;
      return deactivatedRouter;
    };

    const result = (await service.deleteRouter('r-active')) as Extract<
      DeleteRouterResult,
      { outcome: 'deactivated' }
    >;

    assert.equal(result.outcome, 'deactivated');
    assert.deepEqual(result.router, deactivatedRouter);
    assert.equal(updatedData.isActive, false);
    assert.ok(fakeWireguard.getPeer('somePubKey='));
  });

  test('deleteRouter hard-deletes router and unregisters WireGuard peer when no active sessions exist', async () => {
    const existingRouter = {
      id: 'r-idle',
      wgPublicKey: 'idlePubKey=',
      isActive: true,
    };
    await fakeWireguard.addPeer('idlePubKey=', '10.8.0.3');
    mockPrisma.router.findUnique = async () => existingRouter;
    mockPrisma.session.count = async () => 0;

    let deletedId: string | null = null;
    mockPrisma.router.delete = async ({ where }: any) => {
      deletedId = where.id;
      return { id: where.id };
    };

    const result = await service.deleteRouter('r-idle');

    assert.equal(result.outcome, 'deleted');
    assert.equal(deletedId, 'r-idle');
    assert.equal(fakeWireguard.getPeer('idlePubKey='), undefined);
  });

  test('deleteRouter hard-deletes router without calling removePeer when wgPublicKey is absent', async () => {
    const existingRouter = { id: 'r-no-wg', wgPublicKey: null, isActive: true };
    mockPrisma.router.findUnique = async () => existingRouter;
    mockPrisma.session.count = async () => 0;

    let deletedId: string | null = null;
    mockPrisma.router.delete = async ({ where }: any) => {
      deletedId = where.id;
      return { id: where.id };
    };

    fakeWireguard.setFailRemovePeer('removePeer must not be called');

    const result = await service.deleteRouter('r-no-wg');

    assert.equal(result.outcome, 'deleted');
    assert.equal(deletedId, 'r-no-wg');
  });

  describe('testConnection', () => {
    test('throws error if router does not exist', async () => {
      mockPrisma.router.findUnique = async () => null;

      await assert.rejects(
        async () => {
          await service.testConnection('missing-id');
        },
        { message: 'Router not found' }
      );
    });

    test('returns tunnel_offline immediately if WireGuard key configured and handshake is inactive', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-wg-offline',
        wgPublicKey: 'offlineKey=',
        host: '10.250.0.5',
        port: 8728,
        username: 'admin',
        password: 'password',
      });

      fakeWireguard.setHandshake('offlineKey=', null);

      let hotspotCreated = false;
      const hotspotFactory: HotspotClientFactory = (creds) => {
        hotspotCreated = true;
        return new FakeHotspot(creds);
      };
      const customService = new RouterService(mockPrisma, fakeWireguard, hotspotFactory);

      const result = await customService.testConnection('r-wg-offline');

      assert.equal(result.success, false);
      assert.equal(result.status, 'tunnel_offline');
      assert.ok(result.error?.includes('WireGuard tunnel offline'));
      assert.equal(hotspotCreated, false, 'Should not attempt RouterOS connection when tunnel offline');
    });

    test('returns tunnel_offline when WireGuard handshake lookup throws', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-wg-err',
        wgPublicKey: 'errorKey=',
        host: '10.250.0.5',
        port: 8728,
        username: 'admin',
        password: 'password',
      });

      fakeWireguard.setFailGetPeerHandshake(new Error('wg show failed'));

      let hotspotCreated = false;
      const hotspotFactory: HotspotClientFactory = (creds) => {
        hotspotCreated = true;
        return new FakeHotspot(creds);
      };
      const customService = new RouterService(mockPrisma, fakeWireguard, hotspotFactory);

      const result = await customService.testConnection('r-wg-err');

      assert.equal(result.success, false);
      assert.equal(result.status, 'tunnel_offline');
      assert.ok(result.error?.includes('WireGuard tunnel offline'));
      assert.equal(hotspotCreated, false);
    });

    test('returns online and disconnects cleanly on successful connection when handshake active', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-online',
        wgPublicKey: 'onlineKey=',
        host: '10.250.0.6',
        port: 8728,
        username: 'admin',
        password: 'secret',
      });

      fakeWireguard.setHandshake('onlineKey=', new Date());

      let credentialsReceived: HotspotCredentials | undefined;
      const fakeHotspot = new FakeHotspot();
      const hotspotFactory: HotspotClientFactory = (creds) => {
        credentialsReceived = creds;
        return fakeHotspot;
      };

      const customService = new RouterService(mockPrisma, fakeWireguard, hotspotFactory);

      const result = await customService.testConnection('r-online');

      assert.equal(result.success, true);
      assert.equal(result.status, 'online');
      assert.equal(result.message, 'Router connected successfully');
      assert.equal(fakeHotspot.connectCount, 1);
      assert.equal(fakeHotspot.disconnectCount, 1);
      assert.equal(fakeHotspot.connected, false);
      assert.deepEqual(credentialsReceived, {
        host: '10.250.0.6',
        port: 8728,
        username: 'admin',
        password: 'secret',
      });
    });

    test('returns auth_failed when connection fails with authentication credentials error', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-bad-auth',
        wgPublicKey: null,
        host: '192.168.1.1',
        port: 8728,
        username: 'admin',
        password: 'wrong',
      });

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.setConnectError(new Error('cannot log in: invalid user name or password'));
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot);

      const result = await customService.testConnection('r-bad-auth');

      assert.equal(result.success, false);
      assert.equal(result.status, 'auth_failed');
      assert.ok(result.error?.includes('cannot log in'));
    });

    test('returns unreachable when connection fails with network or reachability error', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-unreachable',
        wgPublicKey: null,
        host: '192.168.1.99',
        port: 8728,
        username: 'admin',
        password: 'password',
      });

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.setConnectError(new Error('connect ECONNREFUSED 192.168.1.99:8728'));
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot);

      const result = await customService.testConnection('r-unreachable');

      assert.equal(result.success, false);
      assert.equal(result.status, 'unreachable');
      assert.ok(result.error?.includes('ECONNREFUSED'));
    });
  });

  describe('getActiveUsers / getRouterStatus', () => {
    test('throws error if router does not exist', async () => {
      mockPrisma.router.findUnique = async () => null;

      await assert.rejects(
        async () => {
          await service.getActiveUsers('missing-id');
        },
        { message: 'Router not found' }
      );
    });

    test('queries active hotspot users from RouterOS and returns count and details', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-status',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'password',
      });

      const seededUser = {
        sessionId: '*1',
        username: 'user1',
        ipAddress: '192.168.88.10',
        macAddress: 'AA:BB:CC:DD:EE:01',
        bytesIn: 1000,
        bytesOut: 2000,
        uptime: '10m',
      };

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.seedActiveSession(seededUser);
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot);

      const users = await customService.getActiveUsers('r-status');
      assert.deepEqual(users, [seededUser]);

      const status = await customService.getRouterStatus('r-status');
      assert.equal(status.activeUsers, 1);
      assert.deepEqual(status.users, [seededUser]);
    });
  });

  describe('generateProvisioningScript', () => {
    test('throws error if router does not exist', async () => {
      mockPrisma.router.findUnique = async () => null;

      await assert.rejects(
        async () => {
          await service.generateProvisioningScript('missing-id');
        },
        { message: 'Router not found' }
      );
    });

    test('generates provisioning script for registered router using default generator', async () => {
      const mockRouter = {
        id: 'r-prov-1',
        name: 'Gateway Alpha',
        username: 'billing-api',
        password: 'securepassword',
        wgTunnelIp: '10.250.0.5',
        wgPrivateKey: 'cml2YXRla2V5',
      };

      mockPrisma.router.findUnique = async () => mockRouter;

      const script = await service.generateProvisioningScript('r-prov-1');
      assert.ok(script.includes('# Majal WiFi Billing System - RouterOS v7 Provisioning Script'));
      assert.ok(script.includes('Gateway Alpha'));
      assert.ok(script.includes('10.250.0.5'));
    });

    test('delegates to injected generator with router record and custom options', async () => {
      const mockRouter = {
        id: 'r-prov-custom',
        name: 'Custom Gateway',
        username: 'admin',
        password: 'pass',
      };
      mockPrisma.router.findUnique = async () => mockRouter;

      let passedRouter: any;
      let passedOptions: any;
      const customGenerator = (router: any, options: any) => {
        passedRouter = router;
        passedOptions = options;
        return '# Custom Script Output';
      };

      const customService = new RouterService(mockPrisma, fakeWireguard, undefined, customGenerator, {
        portalDomain: 'custom.portal.com',
      });
      const script = await customService.generateProvisioningScript('r-prov-custom');

      assert.equal(script, '# Custom Script Output');
      assert.deepEqual(passedRouter, mockRouter);
      assert.equal(passedOptions.portalDomain, 'custom.portal.com');
      assert.equal(passedOptions.serverIp, '10.8.0.1');
      assert.equal(passedOptions.tunnelSubnet, '10.8.0.0/24');
    });

    test('passes injected WireguardClient metadata and ProvisioningConfig without reading process.env', async () => {
      const prevPortal = process.env.PORTAL_DOMAIN;
      const prevApi = process.env.API_DOMAIN;
      const prevEndpoint = process.env.WIREGUARD_SERVER_ENDPOINT;
      const prevPubKey = process.env.WIREGUARD_SERVER_PUBLIC_KEY;
      process.env.PORTAL_DOMAIN = 'env-portal.example.com';
      process.env.API_DOMAIN = 'env-api.example.com';
      process.env.WIREGUARD_SERVER_ENDPOINT = 'env-vpn.example.com:51820';
      process.env.WIREGUARD_SERVER_PUBLIC_KEY = 'env-pub-key=';

      try {
        const wg = new FakeWireguard({
          subnet: '10.99.0.0/24',
          serverEndpoint: 'injected-vpn.majal.test:51821',
          serverPublicKey: 'injectedServerPubKey=',
        });
        const configuredService = new RouterService(
          mockPrisma,
          wg,
          undefined,
          undefined,
          {
            jwtSecret: 'injected-secret',
            portalDomain: 'portal.injected.test',
            apiDomain: 'api.injected.test',
          }
        );

        mockPrisma.router.findUnique = async () => ({
          id: 'r-injected',
          name: 'Injected Router',
          username: 'api_user',
          password: 'api_password',
          wgPrivateKey: 'priv_key_base64=',
          wgTunnelIp: '10.99.0.5',
          isActive: true,
        });

        const script = await configuredService.generateProvisioningScript('r-injected');
        assert.ok(script.includes('endpoint-address="injected-vpn.majal.test"'));
        assert.ok(script.includes('endpoint-port=51821'));
        assert.ok(script.includes('public-key="injectedServerPubKey="'));
        assert.ok(script.includes('allowed-address="10.99.0.0/24"'));
        assert.ok(script.includes('address="10.99.0.1/32"'));
        assert.ok(!script.includes('/ip/hotspot'));
        assert.ok(!script.includes('login.html'));
        assert.ok(!script.includes('env-portal.example.com'));
        assert.ok(!script.includes('env-api.example.com'));
        assert.ok(!script.includes('env-vpn.example.com'));
      } finally {
        if (prevPortal === undefined) delete process.env.PORTAL_DOMAIN;
        else process.env.PORTAL_DOMAIN = prevPortal;
        if (prevApi === undefined) delete process.env.API_DOMAIN;
        else process.env.API_DOMAIN = prevApi;
        if (prevEndpoint === undefined) delete process.env.WIREGUARD_SERVER_ENDPOINT;
        else process.env.WIREGUARD_SERVER_ENDPOINT = prevEndpoint;
        if (prevPubKey === undefined) delete process.env.WIREGUARD_SERVER_PUBLIC_KEY;
        else process.env.WIREGUARD_SERVER_PUBLIC_KEY = prevPubKey;
      }
    });
  });

  describe('getProvisioningBundle', () => {
    test('throws error if router does not exist', async () => {
      mockPrisma.router.findUnique = async () => null;
      const configuredService = new RouterService(mockPrisma, fakeWireguard, undefined, undefined, {
        jwtSecret: 'bundle-secret',
      });

      await assert.rejects(
        async () => {
          await configuredService.getProvisioningBundle('missing-id', 'http://localhost:5000');
        },
        { message: 'Router not found' }
      );
    });

    test('builds script, signed 30-minute token, and one-liner using injected apiDomain', async () => {
      const wg = new FakeWireguard({
        subnet: '10.77.0.0/24',
        serverEndpoint: 'vpn.bundle.test:51820',
        serverPublicKey: 'bundleServerPubKey=',
      });
      const configuredService = new RouterService(mockPrisma, wg, undefined, undefined, {
        jwtSecret: 'bundle-secret-123',
        portalDomain: 'portal.bundle.test',
        apiDomain: 'api.bundle.test',
      });

      mockPrisma.router.findUnique = async () => ({
        id: 'r-bundle-1',
        name: 'Bundle Router',
        username: 'api_bundle',
        password: 'bundle_password',
        wgPrivateKey: 'bundle_priv_key=',
        wgTunnelIp: '10.77.0.5',
        isActive: true,
      });

      const bundle = await configuredService.getProvisioningBundle(
        'r-bundle-1',
        'http://127.0.0.1:5000'
      );

      assert.ok(bundle.script.includes('/system/identity set name="Bundle Router"'));
      assert.ok(bundle.script.includes('endpoint-address="vpn.bundle.test"'));
      assert.ok(bundle.script.includes('public-key="bundleServerPubKey="'));
      assert.ok(!bundle.script.includes('/ip/hotspot'));
      assert.ok(!bundle.script.includes('login.html'));
      const match = bundle.oneLiner.match(/\/api\/public\/provision\/([^"]+)"/);
      assert.ok(match && match[1]);
      assert.equal(
        bundle.oneLiner,
        `/tool fetch mode=https check-certificate=no url="https://api.bundle.test/api/public/provision/${match[1]}" dst-path=majal-provision.rsc;:delay 2s;/import majal-provision.rsc`
      );
    });

    test('falls back to fallbackBaseUrl when injected config omits apiDomain even if API_DOMAIN env is set', async () => {
      const prevApi = process.env.API_DOMAIN;
      process.env.API_DOMAIN = 'env-should-be-ignored.test';

      try {
        const configuredService = new RouterService(
          mockPrisma,
          fakeWireguard,
          undefined,
          undefined,
          {
            jwtSecret: 'bundle-fallback-secret',
          }
        );

        mockPrisma.router.findUnique = async () => ({
          id: 'r-bundle-2',
          name: 'Fallback Router',
          username: 'api_fb',
          password: 'fb_password',
          wgPrivateKey: 'fb_priv_key=',
          wgTunnelIp: '10.8.0.5',
          isActive: true,
        });

        const bundle = await configuredService.getProvisioningBundle(
          'r-bundle-2',
          'http://127.0.0.1:5000/'
        );

        const match = bundle.oneLiner.match(/\/api\/public\/provision\/([^"]+)"/);
        assert.ok(match && match[1]);
        assert.equal(
          bundle.oneLiner,
          `/tool fetch mode=https check-certificate=no url="http://127.0.0.1:5000/api/public/provision/${match[1]}" dst-path=majal-provision.rsc;:delay 2s;/import majal-provision.rsc`
        );
      } finally {
        if (prevApi === undefined) delete process.env.API_DOMAIN;
        else process.env.API_DOMAIN = prevApi;
      }
    });
  });

  describe('redeemProvisioningToken', () => {
    const REDEEM_SECRET = 'redeem-test-secret';

    test('redeems valid token with self-cleaning suffix and allows retries within 30-minute window', async () => {
      const wg = new FakeWireguard({
        subnet: '10.66.0.0/24',
        serverEndpoint: 'vpn.redeem.test:51820',
        serverPublicKey: 'redeemServerPubKey=',
      });
      const configuredService = new RouterService(mockPrisma, wg, undefined, undefined, {
        jwtSecret: REDEEM_SECRET,
        portalDomain: 'portal.redeem.test',
        apiDomain: 'api.redeem.test',
      });

      mockPrisma.router.findUnique = async () => ({
        id: 'r-redeem-1',
        name: 'Redeem Router',
        username: 'api_redeem',
        password: 'redeem_password',
        wgPrivateKey: 'redeem_priv_key=',
        wgTunnelIp: '10.66.0.4',
        isActive: true,
      });

      const bundle = await configuredService.getProvisioningBundle(
        'r-redeem-1',
        'http://127.0.0.1:5000'
      );
      const tokenMatch = bundle.oneLiner.match(/\/api\/public\/provision\/([^"]+)"/);
      assert.ok(tokenMatch && tokenMatch[1]);
      const token = tokenMatch[1];

      const firstScript = await configuredService.redeemProvisioningToken(token);
      const retryScript = await configuredService.redeemProvisioningToken(token);

      assert.ok(firstScript.includes('/system/identity set name="Redeem Router"'));
      assert.ok(firstScript.includes('endpoint-address="vpn.redeem.test"'));
      assert.ok(firstScript.includes('public-key="redeemServerPubKey="'));
      assert.ok(firstScript.endsWith('\n/file remove [find name="majal-provision.rsc"]\n'));
      assert.ok(retryScript.includes('/system/identity set name="Redeem Router"'));
      assert.ok(retryScript.endsWith('\n/file remove [find name="majal-provision.rsc"]\n'));
    });

    test('rejects invalid, wrong-purpose, or expired tokens with ProvisioningTokenError', async () => {
      const configuredService = new RouterService(mockPrisma, fakeWireguard, undefined, undefined, {
        jwtSecret: REDEEM_SECRET,
      });

      await assert.rejects(
        async () => configuredService.redeemProvisioningToken('not-a-jwt'),
        (err: unknown) => err instanceof ProvisioningTokenError
      );

      const wrongPurpose = jwt.sign(
        { routerId: 'r-1', purpose: 'auth' },
        REDEEM_SECRET,
        { expiresIn: '30m' }
      );
      await assert.rejects(
        async () => configuredService.redeemProvisioningToken(wrongPurpose),
        (err: unknown) => err instanceof ProvisioningTokenError
      );

      const expired = jwt.sign(
        { routerId: 'r-1', purpose: 'provision' },
        REDEEM_SECRET,
        { expiresIn: -10 }
      );
      await assert.rejects(
        async () => configuredService.redeemProvisioningToken(expired),
        (err: unknown) => err instanceof ProvisioningTokenError
      );
    });

    test('rejects with Router not found when target router does not exist', async () => {
      const configuredService = new RouterService(mockPrisma, fakeWireguard, undefined, undefined, {
        jwtSecret: REDEEM_SECRET,
      });
      mockPrisma.router.findUnique = async () => null;

      const token = jwt.sign(
        { routerId: 'missing-router', purpose: 'provision' },
        REDEEM_SECRET,
        { expiresIn: '30m' }
      );

      await assert.rejects(
        async () => configuredService.redeemProvisioningToken(token),
        { message: 'Router not found' }
      );
    });

    test('rejects inactive router with RouterInactiveError', async () => {
      const configuredService = new RouterService(mockPrisma, fakeWireguard, undefined, undefined, {
        jwtSecret: REDEEM_SECRET,
      });
      mockPrisma.router.findUnique = async () => ({
        id: 'r-inactive',
        name: 'Deactivated Router',
        username: 'api_inactive',
        password: 'inactive_password',
        wgPrivateKey: 'inactive_priv_key=',
        wgTunnelIp: '10.8.0.9',
        isActive: false,
      });

      const token = jwt.sign(
        { routerId: 'r-inactive', purpose: 'provision' },
        REDEEM_SECRET,
        { expiresIn: '30m' }
      );

      await assert.rejects(
        async () => configuredService.redeemProvisioningToken(token),
        (err: unknown) => err instanceof RouterInactiveError
      );
    });
  });

  describe('getRouterInterfaces', () => {
    test('throws Router not found when router is missing', async () => {
      mockPrisma.router.findUnique = async () => null;
      await assert.rejects(
        async () => service.getRouterInterfaces('missing-id'),
        { message: 'Router not found' }
      );
    });

    test('returns live interfaces from HotspotClient with isWan flag', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-ifaces',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
      });
      const fakeHotspot = new FakeHotspot();
      fakeHotspot.seedInterfaces([
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
        { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
      ]);
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot);

      const interfaces = await customService.getRouterInterfaces('r-ifaces');
      assert.deepEqual(interfaces, [
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
        { name: 'wlan1', type: 'wlan', running: false, isWan: false, currentBridge: null },
      ]);
    });
  });

  describe('configureHotspot', () => {
    test('rejects empty ports, unknown ports, and WAN port without persisting', async () => {
      let updateCalled = false;
      mockPrisma.router.findUnique = async () => ({
        id: 'r-cfg',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
      });
      mockPrisma.router.update = async () => {
        updateCalled = true;
        return {};
      };

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.seedInterfaces([
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
      ]);

      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot, undefined, {
        portalDomain: 'portal.majal.test',
        apiDomain: 'api.majal.test',
      });

      await assert.rejects(
        async () => customService.configureHotspot('r-cfg', { ports: [], antiShare: false }),
        /at least one/i
      );

      await assert.rejects(
        async () => customService.configureHotspot('r-cfg', { ports: ['ether1', 'ether2'], antiShare: false }),
        /WAN/i
      );

      await assert.rejects(
        async () => customService.configureHotspot('r-cfg', { ports: ['ether99'], antiShare: false }),
        /Unknown/i
      );

      assert.equal(updateCalled, false);
      assert.equal(fakeHotspot.configureHotspotCalls.length, 0);
    });

    test('executes hotspot build with injected domains and persists hotspotPorts, antiShare, and configuredAt', async () => {
      let persistedPatch: any;
      mockPrisma.router.findUnique = async () => ({
        id: 'r-cfg-ok',
        name: 'Gateway 1',
        location: 'HQ',
        host: '10.250.0.11',
        port: 8728,
        username: 'admin',
        password: 'pw',
        hotspotPorts: [],
        antiShare: false,
        configuredAt: null,
      });
      mockPrisma.router.update = async ({ data }: any) => {
        persistedPatch = data;
        return {
          id: 'r-cfg-ok',
          name: 'Gateway 1',
          location: 'HQ',
          host: '10.250.0.11',
          port: 8728,
          username: 'admin',
          password: 'pw',
          ...data,
        };
      };

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.seedInterfaces([
        { name: 'ether1', type: 'ether', running: true, isWan: true, currentBridge: null },
        { name: 'ether2', type: 'ether', running: true, isWan: false, currentBridge: 'bridge' },
        { name: 'wlan1', type: 'wlan', running: true, isWan: false, currentBridge: null },
      ]);

      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot, undefined, {
        portalDomain: 'portal.majal.test',
        apiDomain: 'api.majal.test',
      });

      const updated = await customService.configureHotspot('r-cfg-ok', {
        ports: ['ether2', 'wlan1', 'ether2'],
        antiShare: true,
      });

      assert.deepEqual(fakeHotspot.configureHotspotCalls, [
        {
          routerId: 'r-cfg-ok',
          ports: ['ether2', 'wlan1'],
          antiShare: true,
          portalDomain: 'portal.majal.test',
          apiDomain: 'api.majal.test',
        },
      ]);
      assert.deepEqual(persistedPatch.hotspotPorts, ['ether2', 'wlan1']);
      assert.equal(persistedPatch.antiShare, true);
      assert.ok(persistedPatch.configuredAt instanceof Date);
      assert.deepEqual(updated.hotspotPorts, ['ether2', 'wlan1']);
      assert.equal(updated.antiShare, true);
      assert.equal(updated.portalUrl, 'https://portal.majal.test/?routerId=r-cfg-ok');
    });
  });

  describe('checkReadiness', () => {
    test('throws RouterNotFoundError when router does not exist', async () => {
      mockPrisma.router.findUnique = async () => null;
      await assert.rejects(
        async () => service.checkReadiness('missing-id'),
        { message: 'Router not found' }
      );
    });

    test('fails tunnel check and skips API/Hotspot/redirect/loginPage checks when WireGuard handshake is inactive', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-wg-down',
        wgPublicKey: 'wgDownKey=',
        host: '10.250.0.10',
        port: 8728,
        username: 'admin',
        password: 'pw',
        hotspotPorts: ['ether2'],
      });
      fakeWireguard.setHandshake('wgDownKey=', null);

      const result = await service.checkReadiness('r-wg-down');
      assert.equal(result.success, false);
      assert.equal(result.ready, false);
      assert.equal(result.status, 'tunnel_offline');
      assert.equal(result.checks.tunnel.passed, false);
      assert.equal(result.checks.api.passed, false);
      assert.equal(result.checks.hotspot.passed, false);
      assert.equal(result.checks.redirect.passed, false);
      assert.equal(result.checks.loginPage.passed, false);
      assert.equal(result.boardModel, null);
      assert.equal(result.routerOsVersion, null);
    });

    test('fails api check with auth_failed or unreachable when RouterOS API fails', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-api-fail',
        wgPublicKey: 'wgUpKey=',
        host: '10.250.0.11',
        port: 8728,
        username: 'admin',
        password: 'bad',
        hotspotPorts: ['ether2'],
      });
      fakeWireguard.setHandshake('wgUpKey=', new Date());

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.setConnectError(new Error('cannot log in: invalid user name or password'));
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot);

      const authRes = await customService.checkReadiness('r-api-fail');
      assert.equal(authRes.success, false);
      assert.equal(authRes.ready, false);
      assert.equal(authRes.status, 'auth_failed');
      assert.equal(authRes.checks.tunnel.passed, true);
      assert.equal(authRes.checks.api.passed, false);
      assert.equal(authRes.checks.hotspot.passed, false);

      fakeHotspot.setConnectError(new Error('connect ETIMEDOUT 10.250.0.11:8728'));
      const unreachRes = await customService.checkReadiness('r-api-fail');
      assert.equal(unreachRes.success, false);
      assert.equal(unreachRes.status, 'unreachable');
      assert.equal(unreachRes.checks.tunnel.passed, true);
      assert.equal(unreachRes.checks.api.passed, false);
    });

    test('returns unconfigured when tunnel + API pass but Hotspot, redirect, or loginPage fail, and online when all 5 pass', async () => {
      mockPrisma.router.findUnique = async () => ({
        id: 'r-ready',
        wgPublicKey: 'wgReadyKey=',
        host: '10.250.0.12',
        port: 8728,
        username: 'admin',
        password: 'pw',
        hotspotPorts: ['ether2', 'wlan1'],
      });
      fakeWireguard.setHandshake('wgReadyKey=', new Date());

      const fakeHotspot = new FakeHotspot();
      fakeHotspot.setSystemResource('hAP ax^2', '7.16.2 (stable)');
      const customService = new RouterService(mockPrisma, fakeWireguard, () => fakeHotspot, undefined, {
        portalDomain: 'portal.majal.test',
        apiDomain: 'api.majal.test',
      });

      const unconfigured = await customService.checkReadiness('r-ready');
      assert.equal(unconfigured.success, false);
      assert.equal(unconfigured.ready, false);
      assert.equal(unconfigured.status, 'unconfigured');
      assert.equal(unconfigured.boardModel, 'hAP ax^2');
      assert.equal(unconfigured.routerOsVersion, '7.16.2 (stable)');
      assert.equal(unconfigured.checks.tunnel.passed, true);
      assert.equal(unconfigured.checks.api.passed, true);
      assert.equal(unconfigured.checks.api.boardModel, 'hAP ax^2');
      assert.equal(unconfigured.checks.api.routerOsVersion, '7.16.2 (stable)');
      assert.equal(unconfigured.checks.hotspot.passed, false);
      assert.equal(unconfigured.checks.redirect.passed, false);
      assert.equal(unconfigured.checks.loginPage.passed, false);

      await fakeHotspot.configureHotspot({
        routerId: 'r-ready',
        ports: ['ether2', 'wlan1'],
        antiShare: true,
        portalDomain: 'portal.majal.test',
        apiDomain: 'api.majal.test',
      });

      const ready = await customService.checkReadiness('r-ready');
      assert.equal(ready.success, true);
      assert.equal(ready.ready, true);
      assert.equal(ready.status, 'online');
      assert.equal(ready.boardModel, 'hAP ax^2');
      assert.equal(ready.routerOsVersion, '7.16.2 (stable)');
      assert.equal(ready.checks.tunnel.passed, true);
      assert.equal(ready.checks.api.passed, true);
      assert.equal(ready.checks.hotspot.passed, true);
      assert.equal(ready.checks.redirect.passed, true);
      assert.equal(ready.checks.loginPage.passed, true);
    });
  });
});
