import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { RouterOSAPI } from 'node-routeros';
import { SessionNotFoundError, SessionService, SessionCleanupResult } from '../sessionService';
import { FakeHotspot, HotspotClientFactory, MikrotikHotspot } from '../hotspotClient';
import { createMockPrisma } from '../../test-utils/mockPrisma';

let connectCalls: number;
let closeCalls: number;
let writtenCommands: Array<{ command: string; args?: string[] }>;
let mockWriteResponses: Record<string, any[]>;

let origConnect: any;
let origClose: any;
let origWrite: any;

describe('Per-router MikrotikService credential wiring', () => {
  beforeEach(() => {
    connectCalls = 0;
    closeCalls = 0;
    writtenCommands = [];
    mockWriteResponses = {};

    origConnect = RouterOSAPI.prototype.connect;
    origClose = RouterOSAPI.prototype.close;
    origWrite = RouterOSAPI.prototype.write;

    (RouterOSAPI.prototype as any).connect = async function () {
      connectCalls++;
      return this;
    };
    (RouterOSAPI.prototype as any).close = async function () {
      closeCalls++;
      return this;
    };
    (RouterOSAPI.prototype as any).write = async function (command: string, args?: string[]) {
      writtenCommands.push({ command, args });
      return mockWriteResponses[command] ?? [];
    };
  });

  afterEach(() => {
    RouterOSAPI.prototype.connect = origConnect;
    RouterOSAPI.prototype.close = origClose;
    RouterOSAPI.prototype.write = origWrite;
  });

  test('MikrotikService built from router record carries correct host/port/username/password', () => {
    const svc = new MikrotikHotspot({ host: '10.0.0.1', port: 8728, username: 'routerAdmin', password: 's3cr3t' });
    assert.equal(svc.host, '10.0.0.1');
    assert.equal(svc.port, 8728);
    assert.equal(svc.username, 'routerAdmin');
    assert.equal(svc.password, 's3cr3t');
  });

  test('MikrotikService port coerced from string', () => {
    const svc = new MikrotikHotspot({ host: '10.0.0.2', port: '9999' as any, username: 'u', password: 'p' });
    assert.equal(svc.port, 9999);
  });

  test('createHotspotUser issued to the correct per-router host', async () => {
    const svc = new MikrotikHotspot({ host: 'router-A', port: 8728, username: 'a', password: 'b' });
    await svc.createHotspotUser('tok-1', 'tok-1', 'plan_abc');

    assert.equal(svc.host, 'router-A');
    assert.equal(connectCalls, 1);
    assert.equal(closeCalls, 1);
    assert.equal(writtenCommands[0].command, '/ip/hotspot/user/add');
    assert.ok(writtenCommands[0].args?.includes('=name=tok-1'));
    assert.ok(writtenCommands[0].args?.includes('=profile=plan_abc'));
  });

  test('removeHotspotUser issued to the correct per-router host', async () => {
    mockWriteResponses['/ip/hotspot/active/print'] = [{ '.id': '*ACT9', user: 'tok-2' }];
    mockWriteResponses['/ip/hotspot/user/print'] = [{ '.id': '*Z9', name: 'tok-2' }];

    const svc = new MikrotikHotspot({ host: 'router-B', port: 8728, username: 'b', password: 'c' });
    await svc.removeHotspotUser('tok-2');

    assert.equal(svc.host, 'router-B');
    assert.equal(writtenCommands.length, 4);
    assert.equal(writtenCommands[0].command, '/ip/hotspot/active/print');
    assert.equal(writtenCommands[1].command, '/ip/hotspot/active/remove');
    assert.deepEqual(writtenCommands[1].args, ['=.id=*ACT9']);
    assert.equal(writtenCommands[2].command, '/ip/hotspot/user/print');
    assert.equal(writtenCommands[3].command, '/ip/hotspot/user/remove');
    assert.deepEqual(writtenCommands[3].args, ['=.id=*Z9']);
  });

  test('createUserProfile writes correct rate-limit arg', async () => {
    const svc = new MikrotikHotspot({ host: 'h', port: 8728, username: 'u', password: 'p' });
    await svc.createUserProfile('plan_xyz', '20M/20M', '3600s');

    assert.equal(writtenCommands[0].command, '/ip/hotspot/user/profile/add');
    const rateArg = writtenCommands[0].args?.find((a) => a.startsWith('=rate-limit='));
    assert.equal(rateArg, '=rate-limit=20M/20M');
  });

  test('two independent MikrotikService instances do not share state', async () => {
    const svcA = new MikrotikHotspot({ host: 'router-A', port: 8728, username: 'a', password: 'p' });
    const svcB = new MikrotikHotspot({ host: 'router-B', port: 9728, username: 'b', password: 'q' });

    assert.notEqual(svcA.host, svcB.host);
    assert.notEqual(svcA.port, svcB.port);
    assert.notEqual(svcA.username, svcB.username);
  });
});

describe('SessionService.parseSpeedLimit (via testable subclass)', () => {
  class TestableSessionService extends SessionService {
    public parseSpeed(s: string) {
      // @ts-expect-error – accessing private member for unit testing
      return this.parseSpeedLimit(s);
    }
  }

  const svc = new TestableSessionService();

  test('converts Mbps string to MikroTik rate-limit format', () => {
    assert.equal(svc.parseSpeed('10Mbps'), '10M/10M');
    assert.equal(svc.parseSpeed('5Mbps'), '5M/5M');
  });

  test('converts Gbps string to G-unit format', () => {
    assert.equal(svc.parseSpeed('1Gbps'), '1G/1G');
  });

  test('handles numeric-only string (defaults to M unit)', () => {
    assert.equal(svc.parseSpeed('25'), '25M/25M');
  });
});

describe('SessionService - custom Prisma client injection', () => {
  test('uses injected prisma client for getUserActiveSessions', async () => {
    const mockSessions = [{ id: 'sess-1', userId: 'user-1', status: 'ACTIVE' }];
    let capturedArgs: any;

    const mockPrisma = {
      session: {
        findMany: async (args: any) => {
          capturedArgs = args;
          return mockSessions;
        },
      },
    } as any;

    const svc = new SessionService(mockPrisma);
    const result = await svc.getUserActiveSessions('user-1');

    assert.deepEqual(result, mockSessions);
    assert.equal(capturedArgs?.where?.userId, 'user-1');
    assert.equal(capturedArgs?.where?.status, 'ACTIVE');
  });

  test('two instances with different prisma clients operate independently', async () => {
    const callsA: string[] = [];
    const callsB: string[] = [];

    const prismaA = { session: { findMany: async () => { callsA.push('A'); return []; } } } as any;
    const prismaB = { session: { findMany: async () => { callsB.push('B'); return []; } } } as any;

    const svcA = new SessionService(prismaA);
    const svcB = new SessionService(prismaB);

    await svcA.getUserActiveSessions('u1');
    await svcB.getUserActiveSessions('u2');

    assert.deepEqual(callsA, ['A']);
    assert.deepEqual(callsB, ['B']);
  });
});

describe('SessionService.terminateSession - MikroTik timeout & resilience', () => {
  test('terminates DB session and does not throw when MikroTik router times out', async () => {
    let updatedStatus: string | null = null;
    const mockPrisma = {
      session: {
        findUnique: async () => ({
          id: 'sess-timeout',
          sessionToken: 'token-timeout',
          routerId: 'router-offline',
          plan: null,
        }),
        update: async ({ data }: any) => {
          updatedStatus = data.status;
          return {};
        },
      },
      router: {
        findUnique: async () => ({
          id: 'router-offline',
          host: '10.250.0.99',
          port: 8728,
          username: 'admin',
          password: 'pw',
        }),
      },
    } as any;

    const fakeHotspot = new FakeHotspot();
    const timeoutErr = new Error('RosException: Timed out after 10 seconds');
    (timeoutErr as any).errno = 'SOCKTMOUT';
    fakeHotspot.setOperationError('removeHotspotUser', timeoutErr);
    const hotspotFactory: HotspotClientFactory = () => fakeHotspot;

    const svc = new SessionService(mockPrisma, hotspotFactory);
    await svc.terminateSession('sess-timeout');
    assert.equal(updatedStatus, 'TERMINATED');
  });

  test('createSession provisions profile and hotspot user through injected FakeHotspot', async () => {
    const mockRouter = {
      id: 'router-1',
      host: '10.250.0.15',
      port: 8728,
      username: 'admin',
      password: 'secret',
    };
    const mockPrisma = {
      plan: {
        findUnique: async () => ({
          id: 'plan-2h',
          duration: 2,
          speedLimit: '10Mbps',
          router: mockRouter,
        }),
      },
      user: {
        findUnique: async () => ({ phone: '08012345678', email: 'user@example.com' }),
      },
      session: {
        create: async ({ data }: any) => ({ id: 'sess-created', ...data }),
      },
    } as any;

    const fakeHotspot = new FakeHotspot();
    const hotspotFactory: HotspotClientFactory = () => fakeHotspot;
    const svc = new SessionService(mockPrisma, hotspotFactory);

    const session = await svc.createSession('user-1', 'plan-2h', 'tok_paid_1');

    assert.equal(session.id, 'sess-created');
    assert.deepEqual(fakeHotspot.profiles.get('plan_plan-2h'), {
      name: 'plan_plan-2h',
      rateLimit: '10M/10M',
      sessionTimeout: '7200s',
    });
    assert.deepEqual(fakeHotspot.users.get('tok_paid_1'), {
      username: 'tok_paid_1',
      password: 'tok_paid_1',
      profile: 'plan_plan-2h',
      disabled: false,
    });
  });

  test('createSession logs device into MikroTik active sessions when ipAddress is provided', async () => {
    const mockRouter = {
      id: 'router-1',
      host: '10.250.0.15',
      port: 8728,
      username: 'admin',
      password: 'secret',
    };
    const mockPrisma = {
      plan: {
        findUnique: async () => ({
          id: 'plan-2h',
          operatorId: 'op-1',
          duration: 2,
          speedLimit: '10Mbps',
          router: mockRouter,
        }),
      },
      user: {
        findUnique: async () => ({ phone: '08012345678', email: 'user@example.com' }),
      },
      session: {
        create: async ({ data }: any) => ({ id: 'sess-created-ip', ...data }),
      },
    } as any;

    const fakeHotspot = new FakeHotspot();
    const svc = new SessionService(mockPrisma, () => fakeHotspot);

    const session = await svc.createSession(
      'user-1',
      'plan-2h',
      'tok_paid_ip',
      undefined,
      undefined,
      'aa:bb:cc:dd:ee:44',
      '10.5.50.44'
    );

    assert.equal(session.ipAddress, '10.5.50.44');
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, 'tok_paid_ip');
    assert.equal(active[0].ipAddress, '10.5.50.44');
    assert.equal(active[0].macAddress, 'aa:bb:cc:dd:ee:44');
  });

  test('connectSession logs active session into MikroTik when ipAddress is provided and persists it', async () => {
    const mockPrisma = createMockPrisma();
    const operator = await mockPrisma.operator.create({
      data: { name: 'Connect Op', slug: 'connect-op' },
    });
    const router = await mockPrisma.router.create({
      data: {
        operatorId: operator.id,
        name: 'Connect Router',
        location: 'Zone C',
        host: '10.250.0.22',
        port: 8728,
        username: 'admin',
        password: 'pw',
        isActive: true,
      },
    });
    const plan = await mockPrisma.plan.create({
      data: {
        operatorId: operator.id,
        name: '1 Hour',
        price: 500,
        duration: 1,
        dataLimit: 'Unlimited',
        speedLimit: '10Mbps',
        routerId: router.id,
        isActive: true,
      },
    });
    const created = await mockPrisma.session.create({
      data: {
        operatorId: operator.id,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'tok_connect_paid',
        macAddress: 'aa:bb:cc:dd:ee:55',
        ipAddress: null,
        endTime: new Date(Date.now() + 3600_000),
        status: 'ACTIVE',
      },
    });

    const fakeHotspot = new FakeHotspot();
    const svc = new SessionService(mockPrisma, () => fakeHotspot);

    const connected = await svc.connectSession('tok_connect_paid', '10.5.50.55', 'aa:bb:cc:dd:ee:55');
    assert.ok(connected);
    assert.equal(connected.id, created.id);

    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, 'tok_connect_paid');
    assert.equal(active[0].ipAddress, '10.5.50.55');

    const persisted = await mockPrisma.session.findUnique({ where: { id: created.id } });
    assert.equal(persisted?.ipAddress, '10.5.50.55');
  });

  test('terminates DB session when router record is missing', async () => {
    let updatedStatus: string | null = null;
    const mockPrisma = {
      session: {
        findUnique: async () => ({
          id: 'sess-no-router',
          sessionToken: 'token-no-router',
          routerId: null,
          plan: null,
        }),
        update: async ({ data }: any) => {
          updatedStatus = data.status;
          return {};
        },
      },
    } as any;

    const svc = new SessionService(mockPrisma);
    await svc.terminateSession('sess-no-router');
    assert.equal(updatedStatus, 'TERMINATED');
  });

  test('throws SessionNotFoundError when session does not exist in DB', async () => {
    const mockPrisma = {
      session: {
        findUnique: async () => null,
      },
    } as any;

    const svc = new SessionService(mockPrisma);
    await assert.rejects(
      async () => svc.terminateSession('nonexistent-id'),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err instanceof SessionNotFoundError);
        assert.equal(err.name, 'SessionNotFoundError');
        assert.equal(err.message, 'Session not found');
        return true;
      }
    );
  });
});

describe('SessionService.cleanupExpiredSessions', () => {
  test('terminates only expired ACTIVE sessions, removes hotspot users, and returns cleanup counts', async () => {
    const mockPrisma = createMockPrisma();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Cleanup Router',
        location: 'Zone A',
        host: '10.250.0.10',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expired1 = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-expired-1',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 3600_000),
      },
    });
    const expired2 = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-expired-2',
        status: 'ACTIVE',
        startTime: new Date(now - 3600_000),
        endTime: new Date(now - 60_000),
      },
    });
    const stillActive = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-active',
        status: 'ACTIVE',
        startTime: new Date(now - 60_000),
        endTime: new Date(now + 3600_000),
      },
    });
    const alreadyTerminated = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-already-terminated',
        status: 'TERMINATED',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 3600_000),
      },
    });

    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.createHotspotUser('tok-expired-1', 'tok-expired-1', 'plan_1');
    await fakeHotspot.createHotspotUser('tok-expired-2', 'tok-expired-2', 'plan_1');
    await fakeHotspot.createHotspotUser('tok-active', 'tok-active', 'plan_1');

    const svc = new SessionService(mockPrisma, () => fakeHotspot);
    const result: SessionCleanupResult = await svc.cleanupExpiredSessions();

    assert.deepEqual(result, { inspected: 2, cleaned: 2, failed: 0 });
    assert.equal((await mockPrisma.session.findUnique({ where: { id: expired1.id } }))?.status, 'TERMINATED');
    assert.equal((await mockPrisma.session.findUnique({ where: { id: expired2.id } }))?.status, 'TERMINATED');
    assert.equal((await mockPrisma.session.findUnique({ where: { id: stillActive.id } }))?.status, 'ACTIVE');
    assert.equal((await mockPrisma.session.findUnique({ where: { id: alreadyTerminated.id } }))?.status, 'TERMINATED');
    assert.equal(fakeHotspot.users.has('tok-expired-1'), false);
    assert.equal(fakeHotspot.users.has('tok-expired-2'), false);
    assert.equal(fakeHotspot.users.has('tok-active'), true);
  });

  test('continues processing remaining sessions when one termination fails and reports inspected/cleaned/failed counts', async () => {
    const mockPrisma = createMockPrisma();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Batch Router',
        location: 'Zone B',
        host: '10.250.0.11',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expiredFail = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-fail',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 3600_000),
      },
    });
    const expiredOk = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-ok',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 1800_000),
      },
    });

    const origUpdate = mockPrisma.session.update.bind(mockPrisma.session);
    (mockPrisma.session as any).update = async (args: any) => {
      if (args?.where?.id === expiredFail.id) {
        throw new Error('Database locked');
      }
      return origUpdate(args);
    };

    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.createHotspotUser('tok-fail', 'tok-fail', 'plan_1');
    await fakeHotspot.createHotspotUser('tok-ok', 'tok-ok', 'plan_1');

    const svc = new SessionService(mockPrisma, () => fakeHotspot);
    const result = await svc.cleanupExpiredSessions();

    assert.deepEqual(result, { inspected: 2, cleaned: 1, failed: 1 });
    assert.equal((await mockPrisma.session.findUnique({ where: { id: expiredFail.id } }))?.status, 'ACTIVE');
    assert.equal((await mockPrisma.session.findUnique({ where: { id: expiredOk.id } }))?.status, 'TERMINATED');
    assert.equal(fakeHotspot.users.has('tok-ok'), false);
  });

  test('marks expired session TERMINATED in DB first even when Hotspot removal fails', async () => {
    const mockPrisma = createMockPrisma();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Offline Router',
        location: 'Zone C',
        host: '10.250.0.12',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expired = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        routerId: router.id,
        sessionToken: 'tok-offline-router',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 60_000),
      },
    });

    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.createHotspotUser('tok-offline-router', 'tok-offline-router', 'plan_1');
    fakeHotspot.setOperationError('removeHotspotUser', new Error('Router unreachable'));

    const warnings: unknown[][] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };

    try {
      const svc = new SessionService(mockPrisma, () => fakeHotspot);
      const result = await svc.cleanupExpiredSessions();

      assert.deepEqual(result, { inspected: 1, cleaned: 1, failed: 0 });
      assert.equal((await mockPrisma.session.findUnique({ where: { id: expired.id } }))?.status, 'TERMINATED');
      assert.ok(warnings.some((args) => String(args[0]).includes('Failed to remove hotspot user tok-offline-router')));
    } finally {
      console.warn = origWarn;
    }
  });
});

describe('SessionService - UserSessionCollaborator methods', () => {
  test('listUserSessions returns all user sessions ordered by startTime desc with plan and router', async () => {
    const mockPrisma = createMockPrisma();
    const user = await mockPrisma.user.create({
      data: { phone: '+254700200001', role: 'CUSTOMER', isActive: true },
    });
    const otherUser = await mockPrisma.user.create({
      data: { phone: '+254700200002', role: 'CUSTOMER', isActive: true },
    });
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Main Hotspot',
        location: 'Lobby',
        host: '10.0.0.1',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: '2hr Express',
        price: 100,
        duration: 2,
        dataLimit: '2GB',
        speedLimit: '10Mbps',
        routerId: router.id,
      },
    });

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'sess-older',
        status: 'TERMINATED',
        startTime: new Date('2026-01-01T10:00:00Z'),
        endTime: new Date('2026-01-01T11:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'sess-newer',
        status: 'ACTIVE',
        startTime: new Date('2026-01-02T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: otherUser.id,
        sessionToken: 'sess-other-user',
        status: 'ACTIVE',
      },
    });

    const svc = new SessionService(mockPrisma);
    const sessions = await svc.listUserSessions(user.id);

    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].sessionToken, 'sess-newer');
    assert.equal(sessions[0].plan?.name, '2hr Express');
    assert.equal(sessions[0].router?.name, 'Main Hotspot');
    assert.equal(sessions[1].sessionToken, 'sess-older');
  });

  test('terminateActiveSessions terminates only ACTIVE sessions for target user and falls back to DB update if terminateSession throws', async () => {
    const mockPrisma = createMockPrisma();
    const user = await mockPrisma.user.create({
      data: { phone: '+254700200003', role: 'CUSTOMER', isActive: true },
    });
    const otherUser = await mockPrisma.user.create({
      data: { phone: '+254700200004', role: 'CUSTOMER', isActive: true },
    });

    const s1 = await mockPrisma.session.create({
      data: { operatorId: 'op-1', userId: user.id, sessionToken: 'active-1', status: 'ACTIVE' },
    });
    const s2 = await mockPrisma.session.create({
      data: { operatorId: 'op-1', userId: user.id, sessionToken: 'active-2', status: 'ACTIVE' },
    });
    const sExpired = await mockPrisma.session.create({
      data: { operatorId: 'op-1', userId: user.id, sessionToken: 'expired-1', status: 'EXPIRED' },
    });
    const sOther = await mockPrisma.session.create({
      data: { operatorId: 'op-1', userId: otherUser.id, sessionToken: 'other-active', status: 'ACTIVE' },
    });

    const svc = new SessionService(mockPrisma);
    const origTerminate = svc.terminateSession.bind(svc);
    svc.terminateSession = async (sessionId: string) => {
      if (sessionId === s2.id) {
        throw new Error('simulated router failure');
      }
      return origTerminate(sessionId);
    };

    const count = await svc.terminateActiveSessions(user.id);

    assert.equal(count, 2);
    const updated1 = await mockPrisma.session.findUnique({ where: { id: s1.id } });
    const updated2 = await mockPrisma.session.findUnique({ where: { id: s2.id } });
    const unchangedExpired = await mockPrisma.session.findUnique({ where: { id: sExpired.id } });
    const unchangedOther = await mockPrisma.session.findUnique({ where: { id: sOther.id } });
    assert.equal(updated1?.status, 'TERMINATED');
    assert.equal(updated2?.status, 'TERMINATED');
    assert.ok(updated2?.endTime instanceof Date);
    assert.equal(unchangedExpired?.status, 'EXPIRED');
    assert.equal(unchangedOther?.status, 'ACTIVE');
  });
});

describe('SessionService.listSessions', () => {
  test('returns paginated sessions ordered by startTime desc with user/plan summaries and status filtering', async () => {
    const mockPrisma = createMockPrisma();
    const user = await mockPrisma.user.create({
      data: {
        phone: '+254700300001',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: 'Daily Unlimited',
        price: 250,
        duration: 24,
        dataLimit: '10GB',
        speedLimit: '20Mbps',
      },
    });

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-1',
        status: 'ACTIVE',
        startTime: new Date('2026-02-01T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-2',
        status: 'TERMINATED',
        startTime: new Date('2026-02-02T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-3',
        status: 'ACTIVE',
        startTime: new Date('2026-02-03T10:00:00Z'),
      },
    });

    const svc = new SessionService(mockPrisma);

    const page1 = await svc.listSessions({ page: 1, limit: 2 });
    assert.equal(page1.sessions.length, 2);
    assert.deepEqual(page1.pagination, { page: 1, limit: 2, total: 3, pages: 2 });
    assert.equal(page1.sessions[0].sessionToken, 'tok-3');
    assert.deepEqual(page1.sessions[0].user, {
      phone: '+254700300001',
    });
    assert.deepEqual(page1.sessions[0].plan, {
      name: 'Daily Unlimited',
      price: 250,
    });
    assert.equal(page1.sessions[1].sessionToken, 'tok-2');

    const page2 = await svc.listSessions({ page: 2, limit: 2 });
    assert.equal(page2.sessions.length, 1);
    assert.equal(page2.sessions[0].sessionToken, 'tok-1');

    const activeOnly = await svc.listSessions({ status: 'ACTIVE' });
    assert.equal(activeOnly.sessions.length, 2);
    assert.deepEqual(activeOnly.pagination, { page: 1, limit: 20, total: 2, pages: 1 });
    assert.ok(activeOnly.sessions.every((s) => s.status === 'ACTIVE'));
  });
});

describe('SessionService - fulfillment, token generation, and MAC persistence', () => {
  test('generateSessionToken returns unique 32-char lowercase hex tokens', () => {
    const svc = new SessionService(createMockPrisma());
    const tokenA = svc.generateSessionToken();
    const tokenB = svc.generateSessionToken();

    assert.match(tokenA, /^[0-9a-f]{32}$/);
    assert.match(tokenB, /^[0-9a-f]{32}$/);
    assert.notEqual(tokenA, tokenB);
  });

  test('createSession persists normalized macAddress when valid and null when invalid or omitted', async () => {
    const mockPrisma = createMockPrisma();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'R1',
        location: 'Loc',
        host: '10.0.0.1',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: '1h',
        price: 50,
        duration: 1,
        dataLimit: '1GB',
        speedLimit: '5Mbps',
        routerId: router.id,
      },
    });
    const user = await mockPrisma.user.create({
      data: { phone: '+254700300001', email: 'mac@example.com', role: 'CUSTOMER' },
    });

    const svc = new SessionService(mockPrisma, () => new FakeHotspot());

    const withValidMac = await svc.createSession(
      user.id,
      plan.id,
      'tok-valid-mac',
      undefined,
      undefined,
      'AA-BB-CC-DD-EE-FF'
    );
    const withInvalidMac = await svc.createSession(
      user.id,
      plan.id,
      'tok-invalid-mac',
      undefined,
      undefined,
      'not-a-mac'
    );
    const withoutMac = await svc.createSession(user.id, plan.id, 'tok-no-mac');

    assert.equal(withValidMac.macAddress, 'aa:bb:cc:dd:ee:ff');
    assert.equal(withInvalidMac.macAddress, null);
    assert.equal(withoutMac.macAddress, null);
  });

  test('findActiveSessionForFulfillment matches active session by userId+planId or normalized macAddress+planId ordered by startTime desc', async () => {
    const mockPrisma = createMockPrisma();
    const svc = new SessionService(mockPrisma);

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-1',
        planId: 'p-1',
        sessionToken: 'tok-terminated',
        status: 'TERMINATED',
        startTime: new Date('2026-02-01T12:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-1',
        planId: 'p-1',
        sessionToken: 'tok-older',
        status: 'ACTIVE',
        startTime: new Date('2026-02-01T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-1',
        planId: 'p-1',
        sessionToken: 'tok-latest',
        status: 'ACTIVE',
        startTime: new Date('2026-02-01T11:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-other',
        planId: 'p-2',
        macAddress: 'aa:bb:cc:dd:ee:01',
        sessionToken: 'tok-mac-match',
        status: 'ACTIVE',
        startTime: new Date('2026-02-01T09:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-other',
        planId: 'p-3',
        macAddress: null,
        sessionToken: 'tok-null-mac',
        status: 'ACTIVE',
        startTime: new Date('2026-02-01T09:00:00Z'),
      },
    });

    const byUser = await svc.findActiveSessionForFulfillment({ userId: 'u-1', planId: 'p-1' });
    assert.equal(byUser?.sessionToken, 'tok-latest');

    const byMac = await svc.findActiveSessionForFulfillment({
      userId: 'u-different',
      planId: 'p-2',
      macAddress: 'AA-BB-CC-DD-EE-01',
    });
    assert.equal(byMac?.sessionToken, 'tok-mac-match');

    const withInvalidMac = await svc.findActiveSessionForFulfillment({
      userId: 'u-missing',
      planId: 'p-3',
      macAddress: 'invalid-mac',
    });
    assert.equal(withInvalidMac, null);
  });

  test('findActiveSessionForFulfillment and fulfillPaidSession ignore expired ACTIVE sessions and create a new paid session', async () => {
    const mockPrisma = createMockPrisma();
    const fakeHotspot = new FakeHotspot();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Expiry Router',
        location: 'Loc',
        host: '10.0.0.4',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: '1h Plan',
        price: 50,
        duration: 1,
        dataLimit: '1GB',
        speedLimit: '10Mbps',
        routerId: router.id,
      },
    });
    const user = await mockPrisma.user.create({
      data: { phone: '+254700300010', email: 'expiry@example.com', role: 'CUSTOMER' },
    });

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: plan.id,
        routerId: router.id,
        macAddress: 'aa:bb:cc:dd:ee:10',
        sessionToken: 'tok-expired-active',
        status: 'ACTIVE',
        startTime: new Date(Date.now() - 2 * 60 * 60 * 1000),
        endTime: new Date(Date.now() - 60 * 1000),
      },
    });

    const svc = new SessionService(mockPrisma, () => fakeHotspot);

    const found = await svc.findActiveSessionForFulfillment({
      userId: user.id,
      planId: plan.id,
      macAddress: 'AA-BB-CC-DD-EE-10',
    });
    assert.equal(found, null);

    const fulfilled = await svc.fulfillPaidSession({
      userId: user.id,
      planId: plan.id,
      macAddress: 'AA-BB-CC-DD-EE-10',
    });
    assert.equal(fulfilled.outcome, 'created');
    assert.notEqual(fulfilled.sessionToken, 'tok-expired-active');
    assert.equal(mockPrisma._store.sessions.length, 2);

    const nonExpired = await svc.findActiveSessionForFulfillment({
      userId: user.id,
      planId: plan.id,
      macAddress: 'AA-BB-CC-DD-EE-10',
    });
    assert.equal(nonExpired?.sessionToken, fulfilled.sessionToken);
  });

  test('findActiveSessionForFulfillment ignores invalid MAC strings rather than querying them as raw trimmed strings', async () => {
    const mockPrisma = createMockPrisma();
    const svc = new SessionService(mockPrisma);

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-owner',
        planId: 'p-raw-mac',
        macAddress: 'invalid-mac',
        sessionToken: 'tok-raw-mac',
        status: 'ACTIVE',
      },
    });

    const byInvalidMac = await svc.findActiveSessionForFulfillment({
      userId: 'u-other',
      planId: 'p-raw-mac',
      macAddress: '  invalid-mac  ',
    });
    assert.equal(byInvalidMac, null);

    const byValidUserWithInvalidMac = await svc.findActiveSessionForFulfillment({
      userId: 'u-owner',
      planId: 'p-raw-mac',
      macAddress: '  invalid-mac  ',
    });
    assert.equal(byValidUserWithInvalidMac?.sessionToken, 'tok-raw-mac');
  });

  test('fulfillPaidSession reuses existing active session matching user or MAC and returns outcome reused', async () => {
    const mockPrisma = createMockPrisma();
    const fakeHotspot = new FakeHotspot();
    const svc = new SessionService(mockPrisma, () => fakeHotspot);

    const existing = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: 'u-other',
        planId: 'p-reuse',
        macAddress: '00:11:22:33:44:55',
        sessionToken: 'tok-existing-paid',
        status: 'ACTIVE',
      },
    });

    const result = await svc.fulfillPaidSession({
      userId: 'u-buyer',
      planId: 'p-reuse',
      macAddress: '00-11-22-33-44-55',
    });

    assert.equal(result.outcome, 'reused');
    assert.equal(result.sessionToken, 'tok-existing-paid');
    assert.equal(result.session.id, existing.id);
    assert.equal(mockPrisma._store.sessions.length, 1);
    assert.equal(fakeHotspot.users.size, 0);
  });

  test('fulfillPaidSession upgrades active non-expired trial matching normalized MAC or userId in-place and returns outcome upgraded', async () => {
    const mockPrisma = createMockPrisma();
    const fakeHotspot = new FakeHotspot();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Trial Router',
        location: 'Loc',
        host: '10.0.0.2',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: 'Gold 4h',
        price: 200,
        duration: 4,
        dataLimit: '4GB',
        speedLimit: '20Mbps',
        routerId: router.id,
      },
    });
    const user = await mockPrisma.user.create({
      data: { phone: '+254700300002', email: 'trial@example.com', role: 'CUSTOMER' },
    });

    await fakeHotspot.createHotspotUser('trial_mac_tok', 'trial_mac_tok', 'trial_10m');
    const trialByMac = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: null,
        planId: null,
        routerId: router.id,
        macAddress: '11:22:33:44:55:66',
        sessionToken: 'trial_mac_tok',
        status: 'ACTIVE',
        isTrial: true,
        wasTrial: true,
        startTime: new Date(Date.now() - 2 * 60 * 1000),
        endTime: new Date(Date.now() + 8 * 60 * 1000),
      },
    });

    const svc = new SessionService(mockPrisma, () => fakeHotspot);
    const macResult = await svc.fulfillPaidSession({
      userId: user.id,
      planId: plan.id,
      macAddress: '11-22-33-44-55-66',
      phone: '+254700300002',
      email: 'trial@example.com',
    });

    assert.equal(macResult.outcome, 'upgraded');
    assert.equal(macResult.sessionToken, 'trial_mac_tok');
    assert.equal(macResult.session.id, trialByMac.id);
    assert.equal(macResult.session.isTrial, false);
    assert.equal(macResult.session.planId, plan.id);
    assert.equal(macResult.session.userId, user.id);
    assert.equal(fakeHotspot.users.get('trial_mac_tok')?.profile, `plan_${plan.id}`);
    assert.equal(fakeHotspot.rateLimits.get('trial_mac_tok'), '20M/20M');

    const user2 = await mockPrisma.user.create({
      data: { phone: '+254700300003', email: 'trial2@example.com', role: 'CUSTOMER' },
    });
    await fakeHotspot.createHotspotUser('trial_user_tok', 'trial_user_tok', 'trial_10m');
    const trialByUser = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user2.id,
        planId: null,
        routerId: router.id,
        macAddress: null,
        sessionToken: 'trial_user_tok',
        status: 'ACTIVE',
        isTrial: true,
        wasTrial: true,
        startTime: new Date(Date.now() - 1 * 60 * 1000),
        endTime: new Date(Date.now() + 9 * 60 * 1000),
      },
    });

    const userResult = await svc.fulfillPaidSession({
      userId: user2.id,
      planId: plan.id,
      macAddress: null,
    });

    assert.equal(userResult.outcome, 'upgraded');
    assert.equal(userResult.sessionToken, 'trial_user_tok');
    assert.equal(userResult.session.id, trialByUser.id);
    assert.equal(userResult.session.isTrial, false);
  });

  test('fulfillPaidSession persists normalized macAddress when upgrading userId-matched Free Trial with macAddress null', async () => {
    const mockPrisma = createMockPrisma();
    const fakeHotspot = new FakeHotspot();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Trial Upgrade Router',
        location: 'Loc',
        host: '10.0.0.5',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: 'Gold 4h',
        price: 200,
        duration: 4,
        dataLimit: '4GB',
        speedLimit: '20Mbps',
        routerId: router.id,
      },
    });
    const user = await mockPrisma.user.create({
      data: { phone: '+254700300011', email: 'trialmac@example.com', role: 'CUSTOMER' },
    });

    await fakeHotspot.createHotspotUser('trial_null_mac', 'trial_null_mac', 'trial_10m');
    const trial = await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: null,
        routerId: router.id,
        macAddress: null,
        sessionToken: 'trial_null_mac',
        status: 'ACTIVE',
        isTrial: true,
        wasTrial: true,
        startTime: new Date(Date.now() - 1 * 60 * 1000),
        endTime: new Date(Date.now() + 9 * 60 * 1000),
      },
    });

    const svc = new SessionService(mockPrisma, () => fakeHotspot);
    const result = await svc.fulfillPaidSession({
      userId: user.id,
      planId: plan.id,
      macAddress: 'AA-BB-CC-DD-EE-22',
    });

    assert.equal(result.outcome, 'upgraded');
    assert.equal(result.session.id, trial.id);
    assert.equal(result.session.macAddress, 'aa:bb:cc:dd:ee:22');
  });

  test('fulfillPaidSession creates new paid session with crypto token and normalized MAC when no active session or non-expired trial exists', async () => {
    const mockPrisma = createMockPrisma();
    const fakeHotspot = new FakeHotspot();
    const router = await mockPrisma.router.create({
      data: { operatorId: 'op-1',
        name: 'Create Router',
        location: 'Loc',
        host: '10.0.0.3',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: { operatorId: 'op-1',
        name: 'Silver 2h',
        price: 100,
        duration: 2,
        dataLimit: '2GB',
        speedLimit: '15Mbps',
        routerId: router.id,
      },
    });
    const user = await mockPrisma.user.create({
      data: { phone: '+254700300004', email: 'newpaid@example.com', role: 'CUSTOMER' },
    });

    await mockPrisma.session.create({
      data: { operatorId: 'op-1',
        userId: user.id,
        planId: null,
        routerId: router.id,
        macAddress: 'aa:bb:cc:dd:ee:99',
        sessionToken: 'trial_expired_tok',
        status: 'ACTIVE',
        isTrial: true,
        wasTrial: true,
        startTime: new Date(Date.now() - 20 * 60 * 1000),
        endTime: new Date(Date.now() - 10 * 60 * 1000),
      },
    });

    const svc = new SessionService(mockPrisma, () => fakeHotspot);
    const result = await svc.fulfillPaidSession({
      userId: user.id,
      planId: plan.id,
      macAddress: 'AA:BB:CC:DD:EE:99',
      phone: '+254700300004',
      email: 'newpaid@example.com',
    });

    assert.equal(result.outcome, 'created');
    assert.match(result.sessionToken, /^[0-9a-f]{32}$/);
    assert.notEqual(result.sessionToken, 'trial_expired_tok');
    assert.equal(result.session.sessionToken, result.sessionToken);
    assert.equal(result.session.macAddress, 'aa:bb:cc:dd:ee:99');
    assert.equal(result.session.userId, user.id);
    assert.equal(result.session.planId, plan.id);
    assert.equal(result.session.status, 'ACTIVE');
    assert.deepEqual(fakeHotspot.users.get(result.sessionToken), {
      username: result.sessionToken,
      password: result.sessionToken,
      profile: `plan_${plan.id}`,
      disabled: false,
    });
  });
});
