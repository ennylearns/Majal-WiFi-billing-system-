import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MikrotikHotspot,
  FakeHotspot,
  HotspotCredentials,
  RouterOSTransport,
  createDefaultHotspotClientFactory,
  formatSpeedLimit,
  formatSessionTimeout,
} from '../hotspotClient';

interface RecordedCommand {
  command: string;
  params?: string[];
}

class FakeRouterOSTransport implements RouterOSTransport {
  public connectCalls = 0;
  public closeCalls = 0;
  public commands: RecordedCommand[] = [];
  public responses = new Map<string, any[]>();
  public connectError: Error | null = null;
  public writeError: Error | null = null;
  public closeError: Error | null = null;

  async connect(): Promise<this> {
    this.connectCalls++;
    if (this.connectError) {
      throw this.connectError;
    }
    return this;
  }

  async close(): Promise<this> {
    this.closeCalls++;
    if (this.closeError) {
      throw this.closeError;
    }
    return this;
  }

  async write(command: string, params?: string[]): Promise<any[]> {
    this.commands.push({ command, params });
    if (this.writeError) {
      throw this.writeError;
    }
    return this.responses.get(command) ?? [];
  }
}

describe('MikrotikHotspot - Credentials & Transport Contract', () => {
  const credentials: HotspotCredentials = {
    host: '10.250.0.10',
    port: 8728,
    username: 'router-admin',
    password: 'secret',
  };

  test('validates credentials and parses port', () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(
      { host: ' 10.250.0.10 ', port: '8729', username: ' admin ', password: 'pw' },
      transport
    );

    assert.equal(client.host, '10.250.0.10');
    assert.equal(client.port, 8729);
    assert.equal(client.username, 'admin');
    assert.equal(client.password, 'pw');

    assert.throws(() => new (MikrotikHotspot as any)(), /requires explicit credentials/);
    assert.throws(() => new MikrotikHotspot({ host: '  ', username: 'admin' }), /requires explicit credentials/);
    assert.throws(() => new MikrotikHotspot({ host: '10.0.0.1', username: '  ' }), /requires explicit credentials/);
  });

  test('connect and disconnect delegate to RouterOS transport even when MOCK_MIKROTIK is true', async () => {
    const originalMock = process.env.MOCK_MIKROTIK;
    process.env.MOCK_MIKROTIK = 'true';
    try {
      const transport = new FakeRouterOSTransport();
      const client = new MikrotikHotspot(credentials, transport);

      await client.connect();
      await client.disconnect();

      assert.equal(transport.connectCalls, 1);
      assert.equal(transport.closeCalls, 1);
    } finally {
      if (originalMock === undefined) {
        delete process.env.MOCK_MIKROTIK;
      } else {
        process.env.MOCK_MIKROTIK = originalMock;
      }
    }
  });

  test('createHotspotUser writes add command and disconnects in finally', async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.createHotspotUser('alice', 'pass123', 'plan_1h');

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: '/ip/hotspot/user/add',
        params: ['=name=alice', '=password=pass123', '=profile=plan_1h', '=disabled=no'],
      },
    ]);
  });

  test('removeHotspotUser looks up user id and removes when present', async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set('/ip/hotspot/user/print', [{ '.id': '*A1', name: 'alice' }]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.removeHotspotUser('alice');

    assert.deepEqual(transport.commands, [
      { command: '/ip/hotspot/user/print', params: ['?name=alice'] },
      { command: '/ip/hotspot/user/remove', params: ['=.id=*A1'] },
    ]);
    assert.equal(transport.closeCalls, 1);
  });

  test('removeHotspotUser skips remove command when user does not exist', async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.removeHotspotUser('ghost');

    assert.deepEqual(transport.commands, [
      { command: '/ip/hotspot/user/print', params: ['?name=ghost'] },
    ]);
    assert.equal(transport.closeCalls, 1);
  });

  test('getActiveUsers maps RouterOS active records and returns empty array on error', async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set('/ip/hotspot/active/print', [
      {
        '.id': '*1',
        user: 'alice',
        address: '192.168.88.10',
        'mac-address': 'aa:bb:cc:dd:ee:ff',
        'bytes-in': '512',
        'bytes-out': '1024',
        uptime: '12m',
      },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    const active = await client.getActiveUsers();
    assert.deepEqual(active, [
      {
        sessionId: '*1',
        username: 'alice',
        ipAddress: '192.168.88.10',
        macAddress: 'aa:bb:cc:dd:ee:ff',
        bytesIn: 512,
        bytesOut: 1024,
        uptime: '12m',
      },
    ]);

    transport.writeError = new Error('timeout');
    const fallback = await client.getActiveUsers();
    assert.deepEqual(fallback, []);
  });

  test('disconnectUser removes active hotspot session by id', async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.disconnectUser('*B9');

    assert.deepEqual(transport.commands, [
      { command: '/ip/hotspot/active/remove', params: ['=.id=*B9'] },
    ]);
    assert.equal(transport.closeCalls, 1);
  });

  test('createUserProfile writes profile add command', async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.createUserProfile('plan_gold', '10M/10M', '3600s');

    assert.deepEqual(transport.commands, [
      {
        command: '/ip/hotspot/user/profile/add',
        params: [
          '=name=plan_gold',
          '=rate-limit=10M/10M',
          '=session-timeout=3600s',
          '=shared-users=1',
          '=status-autorefresh=1m',
        ],
      },
    ]);
  });

  test('updateUserProfile looks up user and updates profile', async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set('/ip/hotspot/user/print', [{ '.id': '*U7', name: 'trial_1' }]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.updateUserProfile('trial_1', 'plan_paid');

    assert.deepEqual(transport.commands, [
      { command: '/ip/hotspot/user/print', params: ['?name=trial_1'] },
      { command: '/ip/hotspot/user/set', params: ['=.id=*U7', '=profile=plan_paid'] },
    ]);
  });

  test('updateActiveUserRateLimit updates matching simple queue and tolerates errors', async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set('/queue/simple/print', [{ '.id': '*Q1', name: '<hotspot-trial_1>' }]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.updateActiveUserRateLimit('trial_1', '5M/5M');

    assert.deepEqual(transport.commands, [
      { command: '/queue/simple/print', params: ['?name=<hotspot-trial_1>'] },
      { command: '/queue/simple/set', params: ['=.id=*Q1', '=max-limit=5M/5M'] },
    ]);

    transport.writeError = new Error('queue not supported');
    await assert.doesNotReject(() => client.updateActiveUserRateLimit('trial_1', '5M/5M'));
  });

  test('getUserUsage parses active session usage and returns null when absent', async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set('/ip/hotspot/active/print', [
      { 'bytes-in': '2048', 'bytes-out': '4096', uptime: '5m' },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    const usage = await client.getUserUsage('alice');
    assert.deepEqual(usage, { bytesIn: 2048, bytesOut: 4096, uptime: '5m' });

    transport.responses.set('/ip/hotspot/active/print', []);
    assert.equal(await client.getUserUsage('nobody'), null);
  });

  test('formatters format speed limit and session timeout', () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    assert.equal(formatSpeedLimit('2M', '5M'), '2M/5M');
    assert.equal(formatSessionTimeout(2), '7200s');
    assert.equal(client.formatSpeedLimit('2M', '5M'), '2M/5M');
    assert.equal(client.formatSessionTimeout(0.5), '1800s');
  });
});

describe('FakeHotspot - In-Memory Hotspot Behavior', () => {
  test('tracks hotspot users, profiles, and rate limits in memory', async () => {
    const hotspot = new FakeHotspot({
      host: '10.250.0.20',
      port: 8728,
      username: 'admin',
      password: 'pw',
    });

    await hotspot.createUserProfile('trial_10m', '2M/1M', '10m');
    await hotspot.createHotspotUser('trial_abc', 'trial_abc', 'trial_10m');

    assert.deepEqual(hotspot.profiles.get('trial_10m'), {
      name: 'trial_10m',
      rateLimit: '2M/1M',
      sessionTimeout: '10m',
    });
    assert.deepEqual(hotspot.users.get('trial_abc'), {
      username: 'trial_abc',
      password: 'trial_abc',
      profile: 'trial_10m',
      disabled: false,
    });

    await hotspot.createUserProfile('plan_paid', '10M/10M', '3600s');
    await hotspot.updateUserProfile('trial_abc', 'plan_paid');
    await hotspot.updateActiveUserRateLimit('trial_abc', '10M/10M');

    assert.equal(hotspot.users.get('trial_abc')?.profile, 'plan_paid');
    assert.equal(hotspot.rateLimits.get('trial_abc'), '10M/10M');

    await hotspot.removeHotspotUser('trial_abc');
    assert.equal(hotspot.users.has('trial_abc'), false);
    assert.equal(hotspot.rateLimits.has('trial_abc'), false);
  });

  test('tracks active sessions, disconnectUser, and getUserUsage', async () => {
    const hotspot = new FakeHotspot();
    hotspot.seedActiveSession({
      sessionId: '*S1',
      username: 'alice',
      ipAddress: '192.168.88.10',
      macAddress: 'aa:bb:cc:dd:ee:01',
      bytesIn: 1000,
      bytesOut: 2500,
      uptime: '15m',
    });

    const active = await hotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, 'alice');

    assert.deepEqual(await hotspot.getUserUsage('alice'), {
      bytesIn: 1000,
      bytesOut: 2500,
      uptime: '15m',
    });
    assert.equal(await hotspot.getUserUsage('bob'), null);

    await hotspot.disconnectUser('*S1');
    assert.deepEqual(await hotspot.getActiveUsers(), []);
  });

  test('tracks connection lifecycle and supports failure injection', async () => {
    const hotspot = new FakeHotspot();
    await hotspot.connect();
    assert.equal(hotspot.connected, true);
    assert.equal(hotspot.connectCount, 1);

    await hotspot.disconnect();
    assert.equal(hotspot.connected, false);
    assert.equal(hotspot.disconnectCount, 1);

    hotspot.setConnectError(new Error('cannot log in'));
    await assert.rejects(() => hotspot.connect(), /cannot log in/);

    hotspot.setOperationError('removeHotspotUser', new Error('timeout'));
    await assert.rejects(() => hotspot.removeHotspotUser('alice'), /timeout/);
  });

  test('formatSpeedLimit and formatSessionTimeout match shared formatters', () => {
    const hotspot = new FakeHotspot();
    assert.equal(hotspot.formatSpeedLimit('5M', '10M'), '5M/10M');
    assert.equal(hotspot.formatSessionTimeout(3), '10800s');
  });
});

describe('createDefaultHotspotClientFactory - Startup Selection', () => {
  const creds: HotspotCredentials = {
    host: '10.250.0.5',
    port: 8728,
    username: 'admin',
    password: 'secret',
  };

  test('selects FakeHotspot when MOCK_MIKROTIK is true', () => {
    const factory = createDefaultHotspotClientFactory({ MOCK_MIKROTIK: 'true' });
    const client = factory(creds);
    assert.ok(client instanceof FakeHotspot);
  });

  test('selects FakeHotspot when MOCK_SERVICES is true', () => {
    const factory = createDefaultHotspotClientFactory({ MOCK_SERVICES: 'true' });
    const client = factory(creds);
    assert.ok(client instanceof FakeHotspot);
  });

  test('selects MikrotikHotspot when neither mock flag is true and freezes decision at creation time', () => {
    const env: NodeJS.ProcessEnv = {};
    const factory = createDefaultHotspotClientFactory(env);
    env.MOCK_MIKROTIK = 'true';
    env.MOCK_SERVICES = 'true';

    const client = factory(creds);
    assert.ok(client instanceof MikrotikHotspot);
  });
});
