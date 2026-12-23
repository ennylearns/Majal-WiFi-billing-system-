import http from 'http';
import { AddressInfo } from 'net';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import cron from 'node-cron';
import { createMockPrisma } from './test-utils/mockPrisma';
import { createBackendServices } from './composition';
import { createApp } from './app';
import { RouterService } from './services/routerService';
import { SessionService } from './services/sessionService';
import { SubscriptionService } from './services/subscriptionService';
import { GatewayResolver } from './services/gatewayResolver';
import { PaymentService } from './services/paymentService';
import { VoucherService } from './services/voucherService';
import { UserAuthService } from './services/userAuthService';
import { OperatorService } from './services/operatorService';
import { LogoStorage } from './services/logoStorage';
import { WireguardClient } from './services/wireguardClient';

function createFakeWireguard(): WireguardClient {
  return {
    getInterfaceName: () => 'wg0',
    getServerEndpoint: () => '127.0.0.1:51820',
    getServerPublicKey: () => 'server-key',
    getServerIp: () => '10.10.0.1',
    getSubnet: () => '10.10.0.0/16',
    addPeer: async () => undefined,
    removePeer: async () => undefined,
    getPeerHandshake: async () => ({
      isConnected: false,
      lastHandshakeTime: null,
    }),
    getAllPeerHandshakes: async () => new Map(),
    checkHealth: async () => ({ status: 'ok', message: 'ok' }),
  };
}

function createFakeLogoStorage(): LogoStorage {
  return {
    uploadLogo: async () => '/uploads/logos/test.png',
  };
}

describe('createBackendServices', () => {
  test('wires the full backend service graph with injected prisma', () => {
    const prisma = createMockPrisma();
    const services = createBackendServices({ prisma });

    assert.equal(services.prisma, prisma);
    assert.ok(services.wireguard);
    assert.ok(services.routerService instanceof RouterService);
    assert.ok(services.sessionService instanceof SessionService);
    assert.ok(services.subscriptionService instanceof SubscriptionService);
    assert.ok(services.gatewayResolver instanceof GatewayResolver);
    assert.ok(services.paymentService instanceof PaymentService);
    assert.ok(services.voucherService instanceof VoucherService);
    assert.ok(services.userAuthService instanceof UserAuthService);
    assert.ok(services.logoStorage);
    assert.ok(services.operatorService instanceof OperatorService);
    assert.equal(typeof services.bachsConfigured, 'boolean');
  });

  test('honors partial overrides without replacing provided services', () => {
    const prisma = createMockPrisma();
    const wireguard = createFakeWireguard();
    const logoStorage = createFakeLogoStorage();
    const sessionService = new SessionService(prisma);
    const subscriptionService = new SubscriptionService(prisma);
    const operatorService = new OperatorService(prisma, subscriptionService, logoStorage);
    const routerService = new RouterService(prisma, wireguard);
    const userAuthService = new UserAuthService(prisma, sessionService);
    const gatewayResolver = new GatewayResolver(prisma, {
      fetchFn: fetch,
      clock: Date.now,
      encryptionKey: '',
    });
    const paymentService = new PaymentService(
      prisma,
      undefined,
      sessionService,
      gatewayResolver,
      subscriptionService
    );
    const voucherService = new VoucherService(prisma, {
      sessionService,
      subscriptionService,
    });

    const services = createBackendServices({
      prisma,
      wireguard,
      logoStorage,
      sessionService,
      subscriptionService,
      operatorService,
      routerService,
      userAuthService,
      gatewayResolver,
      paymentService,
      voucherService,
      bachsConfigured: true,
    });

    assert.equal(services.prisma, prisma);
    assert.equal(services.wireguard, wireguard);
    assert.equal(services.logoStorage, logoStorage);
    assert.equal(services.sessionService, sessionService);
    assert.equal(services.subscriptionService, subscriptionService);
    assert.equal(services.operatorService, operatorService);
    assert.equal(services.routerService, routerService);
    assert.equal(services.userAuthService, userAuthService);
    assert.equal(services.gatewayResolver, gatewayResolver);
    assert.equal(services.paymentService, paymentService);
    assert.equal(services.voucherService, voucherService);
    assert.equal(services.bachsConfigured, true);
  });

  test('derives bachsConfigured from BACHS_API_KEY when not overridden', () => {
    const original = process.env.BACHS_API_KEY;
    try {
      process.env.BACHS_API_KEY = '   ';
      assert.equal(createBackendServices({ prisma: createMockPrisma() }).bachsConfigured, false);

      process.env.BACHS_API_KEY = 'sk_sandbox_test';
      assert.equal(createBackendServices({ prisma: createMockPrisma() }).bachsConfigured, true);
    } finally {
      if (original === undefined) {
        delete process.env.BACHS_API_KEY;
      } else {
        process.env.BACHS_API_KEY = original;
      }
    }
  });
});

async function withServer(
  app: ReturnType<typeof createApp>,
  run: (baseUrl: string) => Promise<void>
) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

describe('createApp', () => {
  test('mounts health, security headers, all six route groups, and error handler without listening or scheduling cron', async () => {
    const prisma = createMockPrisma();
    const originalSchedule = cron.schedule;
    let cronCalls = 0;
    cron.schedule = ((..._args: unknown[]) => {
      cronCalls += 1;
      return {} as ReturnType<typeof cron.schedule>;
    }) as typeof cron.schedule;

    try {
      const app = createApp({ prisma });
      assert.equal(cronCalls, 0);

      await withServer(app, async (baseUrl) => {
        const healthRes = await fetch(`${baseUrl}/health`);
        assert.equal(healthRes.status, 200);
        const healthBody = (await healthRes.json()) as {
          status: string;
          timestamp: string;
        };
        assert.equal(healthBody.status, 'OK');
        assert.ok(healthBody.timestamp);
        assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');

        const authRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(authRes.status, 400);

        const adminRes = await fetch(`${baseUrl}/api/admin/health`);
        assert.equal(adminRes.status, 401);

        const publicRes = await fetch(`${baseUrl}/api/public/plans`);
        assert.equal(publicRes.status, 200);
        const publicBody = (await publicRes.json()) as { success: boolean };
        assert.equal(publicBody.success, true);

        const paymentsRes = await fetch(`${baseUrl}/api/payments`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(paymentsRes.status, 400);

        const billingRes = await fetch(`${baseUrl}/api/billing/webhook/bachs`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ event: 'test' }),
        });
        assert.ok([401, 500].includes(billingRes.status));

        const platformRes = await fetch(`${baseUrl}/api/platform/operators`);
        assert.equal(platformRes.status, 401);

        const badJsonRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{bad-json',
        });
        assert.equal(badJsonRes.status, 500);
        const badJsonBody = (await badJsonRes.json()) as { error: string };
        assert.equal(badJsonBody.error, 'Internal server error');
      });
    } finally {
      cron.schedule = originalSchedule;
      await prisma.$disconnect();
    }
  });
});
