import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { HealthService } from '../healthService';
import { FakeWireguard } from '../wireguardClient';

describe('HealthService Unit Tests', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('PostgreSQL Check', () => {
    test('returns ok with message when prisma $queryRaw succeeds', async () => {
      const stubPrisma = {
        $queryRaw: async () => [{ '?column?': 1 }],
      };
      const service = new HealthService(stubPrisma, new FakeWireguard());
      const result = await service.checkPostgres();

      assert.equal(result.status, 'ok');
      assert.equal(result.message, 'Connected');
    });

    test('returns error with error message when prisma $queryRaw throws', async () => {
      const stubPrisma = {
        $queryRaw: async () => {
          throw new Error('Connection refused');
        },
      };
      const service = new HealthService(stubPrisma, new FakeWireguard());
      const result = await service.checkPostgres();

      assert.equal(result.status, 'error');
      assert.equal(result.message, 'Connection refused');
    });
  });

  describe('Bachs Check', () => {
    test('returns ok when BACHS_API_KEY is defined', () => {
      process.env.BACHS_API_KEY = 'sk_sandbox_1234567890';
      const service = new HealthService({}, new FakeWireguard());
      const result = service.checkBachs();

      assert.equal(result.status, 'ok');
      assert.equal(result.message, 'Configured');
    });

    test('returns error when BACHS_API_KEY is missing or empty', () => {
      delete process.env.BACHS_API_KEY;
      const service = new HealthService({}, new FakeWireguard());
      const result = service.checkBachs();

      assert.equal(result.status, 'error');
      assert.equal(result.message, 'BACHS_API_KEY is not set');
    });
  });

  describe('WireGuard Check', () => {
    test('delegates to WireguardClient and returns ok when interface is active', async () => {
      const wireguard = new FakeWireguard();
      const service = new HealthService({}, wireguard);
      const result = await service.checkWireguard();

      assert.equal(result.status, 'ok');
      assert.equal(result.message, 'Interface active');
    });

    test('delegates to WireguardClient and returns error when WireGuard check reports error', async () => {
      const wireguard = new FakeWireguard();
      wireguard.setHealth({
        status: 'error',
        message: 'Command failed: wg show\nwg: command not found',
      });
      const service = new HealthService({}, wireguard);
      const result = await service.checkWireguard();

      assert.equal(result.status, 'error');
      assert.ok(result.message?.includes('Command failed'));
    });

    test('returns error if WireguardClient checkHealth rejects unexpectedly', async () => {
      const wireguard = new FakeWireguard();
      wireguard.checkHealth = async () => {
        throw new Error('Unexpected WireGuard failure');
      };
      const service = new HealthService({}, wireguard);
      const result = await service.checkWireguard();

      assert.equal(result.status, 'error');
      assert.equal(result.message, 'Unexpected WireGuard failure');
    });
  });

  describe('Aggregated checkHealth()', () => {
    test('aggregates postgres, bachs, and wireguard statuses', async () => {
      process.env.BACHS_API_KEY = 'sk_live_abc';
      const stubPrisma = {
        $queryRaw: async () => [{ '?column?': 1 }],
      };
      const wireguard = new FakeWireguard();

      const service = new HealthService(stubPrisma, wireguard);
      const result = await service.checkHealth();

      assert.deepEqual(result, {
        postgres: { status: 'ok', message: 'Connected' },
        bachs: { status: 'ok', message: 'Configured' },
        wireguard: { status: 'ok', message: 'Interface active' },
      });
    });
  });
});
