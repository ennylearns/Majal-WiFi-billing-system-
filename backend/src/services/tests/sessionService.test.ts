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
    mockWriteResponses['/ip/hotspot/user/print'] = [{ '.id': '*Z9', name: 'tok-2' }];

    const svc = new MikrotikHotspot({ host: 'router-B', port: 8728, username: 'b', password: 'c' });
    await svc.removeHotspotUser('tok-2');

    assert.equal(svc.host, 'router-B');
    assert.equal(writtenCommands.length, 2);
    assert.equal(writtenCommands[0].command, '/ip/hotspot/user/print');
    assert.equal(writtenCommands[1].command, '/ip/hotspot/user/remove');
    assert.deepEqual(writtenCommands[1].args, ['=.id=*Z9']);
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

  test('uses injected prisma client for updateSessionUsage', async () => {
    let updatedArgs: any;

    const mockPrisma = {
      session: {
        update: async (args: any) => {
          updatedArgs = args;
          return {};
        },
      },
    } as any;

    const svc = new SessionService(mockPrisma);
    await svc.updateSessionUsage('tok-abc', 1024);

    assert.equal(updatedArgs?.where?.sessionToken, 'tok-abc');
    assert.equal(updatedArgs?.data?.dataUsed, 1024);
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
      data: {
        name: 'Cleanup Router',
        location: 'Zone A',
        host: '10.250.0.10',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expired1 = await mockPrisma.session.create({
      data: {
        routerId: router.id,
        sessionToken: 'tok-expired-1',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 3600_000),
      },
    });
    const expired2 = await mockPrisma.session.create({
      data: {
        routerId: router.id,
        sessionToken: 'tok-expired-2',
        status: 'ACTIVE',
        startTime: new Date(now - 3600_000),
        endTime: new Date(now - 60_000),
      },
    });
    const stillActive = await mockPrisma.session.create({
      data: {
        routerId: router.id,
        sessionToken: 'tok-active',
        status: 'ACTIVE',
        startTime: new Date(now - 60_000),
        endTime: new Date(now + 3600_000),
      },
    });
    const alreadyTerminated = await mockPrisma.session.create({
      data: {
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
      data: {
        name: 'Batch Router',
        location: 'Zone B',
        host: '10.250.0.11',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expiredFail = await mockPrisma.session.create({
      data: {
        routerId: router.id,
        sessionToken: 'tok-fail',
        status: 'ACTIVE',
        startTime: new Date(now - 7200_000),
        endTime: new Date(now - 3600_000),
      },
    });
    const expiredOk = await mockPrisma.session.create({
      data: {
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
      data: {
        name: 'Offline Router',
        location: 'Zone C',
        host: '10.250.0.12',
        username: 'admin',
        password: 'pw',
      },
    });

    const now = Date.now();
    const expired = await mockPrisma.session.create({
      data: {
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
  test('listUserSessions returns all user sessions ordered by startTime desc with plan, router, and numeric dataUsed', async () => {
    const mockPrisma = createMockPrisma();
    const user = await mockPrisma.user.create({
      data: { phone: '+254700200001', role: 'CUSTOMER', isActive: true },
    });
    const otherUser = await mockPrisma.user.create({
      data: { phone: '+254700200002', role: 'CUSTOMER', isActive: true },
    });
    const router = await mockPrisma.router.create({
      data: {
        name: 'Main Hotspot',
        location: 'Lobby',
        host: '10.0.0.1',
        username: 'admin',
        password: 'pw',
      },
    });
    const plan = await mockPrisma.plan.create({
      data: {
        name: '2hr Express',
        price: 100,
        duration: 2,
        dataLimit: '2GB',
        speedLimit: '10Mbps',
        routerId: router.id,
      },
    });

    await mockPrisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'sess-older',
        status: 'TERMINATED',
        dataUsed: BigInt(1024),
        startTime: new Date('2026-01-01T10:00:00Z'),
        endTime: new Date('2026-01-01T11:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        routerId: router.id,
        sessionToken: 'sess-newer',
        status: 'ACTIVE',
        dataUsed: BigInt(2048),
        startTime: new Date('2026-01-02T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: {
        userId: otherUser.id,
        sessionToken: 'sess-other-user',
        status: 'ACTIVE',
        dataUsed: BigInt(999),
      },
    });

    const svc = new SessionService(mockPrisma);
    const sessions = await svc.listUserSessions(user.id);

    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].sessionToken, 'sess-newer');
    assert.equal(sessions[0].dataUsed, 2048);
    assert.equal(typeof sessions[0].dataUsed, 'number');
    assert.equal(sessions[0].plan?.name, '2hr Express');
    assert.equal(sessions[0].router?.name, 'Main Hotspot');
    assert.equal(sessions[1].sessionToken, 'sess-older');
    assert.equal(sessions[1].dataUsed, 1024);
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
      data: { userId: user.id, sessionToken: 'active-1', status: 'ACTIVE' },
    });
    const s2 = await mockPrisma.session.create({
      data: { userId: user.id, sessionToken: 'active-2', status: 'ACTIVE' },
    });
    const sExpired = await mockPrisma.session.create({
      data: { userId: user.id, sessionToken: 'expired-1', status: 'EXPIRED' },
    });
    const sOther = await mockPrisma.session.create({
      data: { userId: otherUser.id, sessionToken: 'other-active', status: 'ACTIVE' },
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
  test('returns paginated sessions ordered by startTime desc with user/plan summaries, status filtering, and numeric dataUsed', async () => {
    const mockPrisma = createMockPrisma();
    const user = await mockPrisma.user.create({
      data: {
        phone: '+254700300001',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const plan = await mockPrisma.plan.create({
      data: {
        name: 'Daily Unlimited',
        price: 250,
        duration: 24,
        dataLimit: '10GB',
        speedLimit: '20Mbps',
      },
    });

    await mockPrisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-1',
        status: 'ACTIVE',
        dataUsed: BigInt(100),
        startTime: new Date('2026-02-01T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-2',
        status: 'TERMINATED',
        dataUsed: BigInt(2048),
        startTime: new Date('2026-02-02T10:00:00Z'),
      },
    });
    await mockPrisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'tok-3',
        status: 'ACTIVE',
        dataUsed: BigInt(4096),
        startTime: new Date('2026-02-03T10:00:00Z'),
      },
    });

    const svc = new SessionService(mockPrisma);

    const page1 = await svc.listSessions({ page: 1, limit: 2 });
    assert.equal(page1.sessions.length, 2);
    assert.deepEqual(page1.pagination, { page: 1, limit: 2, total: 3, pages: 2 });
    assert.equal(page1.sessions[0].sessionToken, 'tok-3');
    assert.equal(page1.sessions[0].dataUsed, 4096);
    assert.equal(typeof page1.sessions[0].dataUsed, 'number');
    assert.deepEqual(page1.sessions[0].user, {
      phone: '+254700300001',
      firstName: 'Ada',
      lastName: 'Lovelace',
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
