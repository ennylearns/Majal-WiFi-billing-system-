import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  SessionService,
  normalizeMac,
  isValidMac,
  TrialCooldownError,
  TrialStartInProgressError,
  OperatorSubscriptionLockedError,
} from '../sessionService';
import { FakeHotspot, HotspotClientFactory } from '../hotspotClient';

describe('Trial Session Service - MAC formatting & validation', () => {
  test('isValidMac accepts standard colon, hyphen, or unseparated 12-hex strings', () => {
    assert.equal(isValidMac('00:1A:2B:3C:4D:5E'), true);
    assert.equal(isValidMac('00-1a-2b-3c-4d-5e'), true);
    assert.equal(isValidMac('001A2B3C4D5E'), true);
    assert.equal(isValidMac('invalid-mac'), false);
    assert.equal(isValidMac(''), false);
    assert.equal(isValidMac('00:1A:2B:3C:4D:5Z'), false);
  });

  test('normalizeMac normalizes any valid MAC to lowercase colon-separated format', () => {
    assert.equal(normalizeMac('00:1A:2B:3C:4D:5E'), '00:1a:2b:3c:4d:5e');
    assert.equal(normalizeMac('00-1A-2B-3C-4D-5E'), '00:1a:2b:3c:4d:5e');
    assert.equal(normalizeMac('001a2b3c4d5e'), '00:1a:2b:3c:4d:5e');
  });

  test('normalizeMac throws for invalid MAC', () => {
    assert.throws(() => normalizeMac('not-a-mac'), /Invalid MAC address/i);
  });
});

describe('Trial Session Service - Cooldown and Provisioning', () => {
  let fakeHotspot: FakeHotspot;
  let hotspotFactory: HotspotClientFactory;

  beforeEach(() => {
    fakeHotspot = new FakeHotspot();
    hotspotFactory = () => fakeHotspot;
  });

  test('getTrialStatus returns ELIGIBLE when no previous trial exists', async () => {
    const mockPrisma: any = {
      session: {
        findFirst: async () => null,
      },
    };

    const service = new SessionService(mockPrisma);
    const status = await service.getTrialStatus('00:11:22:33:44:55');

    assert.equal(status.status, 'ELIGIBLE');
    assert.equal(status.isEligible, true);
    assert.equal(status.inCooldown, false);
  });

  test('getTrialStatus returns ACTIVE when a trial is currently running', async () => {
    const now = new Date();
    const endTime = new Date(now.getTime() + 6 * 60 * 1000);
    const mockSession = {
      id: 'sess-active-trial',
      sessionToken: 'trial_abc123',
      macAddress: '00:11:22:33:44:55',
      routerId: 'router-1',
      startTime: new Date(now.getTime() - 4 * 60 * 1000),
      endTime,
      status: 'ACTIVE',
      isTrial: true,
    };

    const mockPrisma: any = {
      session: {
        findFirst: async () => mockSession,
      },
    };

    const service = new SessionService(mockPrisma);
    const status = await service.getTrialStatus('00:11:22:33:44:55');

    assert.equal(status.status, 'ACTIVE');
    assert.equal(status.isEligible, false);
    assert.equal(status.inCooldown, false);
    assert.ok(status.remainingSeconds! > 0 && status.remainingSeconds! <= 360);
    assert.equal(status.session?.id, 'sess-active-trial');
  });

  test('getTrialStatus returns COOLDOWN when trial was used 2 hours ago', async () => {
    const now = new Date();
    const startTime = new Date(now.getTime() - (2 * 60 * 60 * 1000 - 60_000));
    const endTime = new Date(startTime.getTime() + 10 * 60 * 1000);
    const mockSession = {
      id: 'sess-old-trial',
      sessionToken: 'trial_old',
      macAddress: '00:11:22:33:44:55',
      routerId: 'router-1',
      startTime,
      endTime,
      status: 'EXPIRED',
      isTrial: true,
    };

    const mockPrisma: any = {
      session: {
        findFirst: async () => mockSession,
      },
    };

    const service = new SessionService(mockPrisma);
    const status = await service.getTrialStatus('00:11:22:33:44:55');

    assert.equal(status.status, 'COOLDOWN');
    assert.equal(status.isEligible, false);
    assert.equal(status.inCooldown, true);
    assert.equal(status.remainingHours, 22);
    assert.ok(status.remainingMinutes !== undefined);
  });

  test('getTrialStatus returns ELIGIBLE when trial was used > 24 hours ago', async () => {
    const now = new Date();
    const startTime = new Date(now.getTime() - 25 * 60 * 60 * 1000);
    const endTime = new Date(startTime.getTime() + 10 * 60 * 1000);
    const mockSession = {
      id: 'sess-yesterday-trial',
      macAddress: '00:11:22:33:44:55',
      startTime,
      endTime,
      status: 'EXPIRED',
      isTrial: true,
    };

    const mockPrisma: any = {
      session: {
        findFirst: async ({ where }: any) => {
          if (where.startTime?.gte && where.startTime.gte > startTime) {
            return null;
          }
          return mockSession;
        },
      },
    };

    const service = new SessionService(mockPrisma);
    const status = await service.getTrialStatus('00:11:22:33:44:55');

    assert.equal(status.status, 'ELIGIBLE');
    assert.equal(status.isEligible, true);
    assert.equal(status.inCooldown, false);
  });

  test('startTrialSession creates profile, hotspot user and session for eligible MAC', async () => {
    const mockRouter = {
      id: 'r-1',
      host: '10.250.0.10',
      port: 8728,
      username: 'admin',
      password: 'pwd',
      isActive: true,
    };

    let createdSessionData: any = null;

    const mockPrisma: any = {
      router: {
        findUnique: async () => mockRouter,
      },
      session: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdSessionData = data;
          return {
            id: 'sess-new-trial-1',
            ...data,
          };
        },
      },
    };

    const service = new SessionService(mockPrisma, hotspotFactory);
    const result = await service.startTrialSession({
      routerId: 'r-1',
      macAddress: 'AA-BB-CC-DD-EE-FF',
      ipAddress: '192.168.88.50',
    });

    assert.equal(result.session.id, 'sess-new-trial-1');
    assert.equal(createdSessionData.macAddress, 'aa:bb:cc:dd:ee:ff');
    assert.equal(createdSessionData.ipAddress, '192.168.88.50');
    assert.equal(createdSessionData.isTrial, true);
    assert.equal(createdSessionData.status, 'ACTIVE');

    const startMs = createdSessionData.startTime.getTime();
    const endMs = createdSessionData.endTime.getTime();
    assert.equal(endMs - startMs, 10 * 60 * 1000);

    assert.deepEqual(fakeHotspot.profiles.get('trial_10m'), {
      name: 'trial_10m',
      rateLimit: '2M/1M',
      sessionTimeout: '10m',
    });
    assert.deepEqual(fakeHotspot.users.get('AA:BB:CC:DD:EE:FF'), {
      username: 'AA:BB:CC:DD:EE:FF',
      password: '',
      profile: 'trial_10m',
      disabled: false,
    });
    const activeUsers = await fakeHotspot.getActiveUsers();
    assert.equal(activeUsers.length, 1);
    assert.equal(activeUsers[0].username, 'AA:BB:CC:DD:EE:FF');
    assert.equal(activeUsers[0].ipAddress, '192.168.88.50');
    assert.equal(activeUsers[0].macAddress, 'aa:bb:cc:dd:ee:ff');
  });

  test('startTrialSession rejects with OperatorSubscriptionLockedError when operator is SOFT_LOCKED or SUSPENDED', async () => {
    for (const lockedStatus of ['SOFT_LOCKED', 'SUSPENDED'] as const) {
      fakeHotspot.reset();
      const mockPrisma: any = {
        router: {
          findUnique: async () => ({
            id: 'r-1',
            operatorId: 'op-locked',
            host: '10.250.0.10',
            port: 8728,
            username: 'admin',
            password: 'pwd',
            isActive: true,
          }),
        },
        operator: {
          findUnique: async () => ({
            freeTrialEnabled: true,
            freeTrialDurationMinutes: 10,
            billingExempt: false,
            subscriptionStatus: lockedStatus,
            trialEndsAt: null,
            subscriptionExpiresAt: null,
            graceEndsAt: null,
          }),
        },
        session: {
          findFirst: async () => null,
        },
      };

      const service = new SessionService(mockPrisma, hotspotFactory);
      await assert.rejects(
        () =>
          service.startTrialSession({
            routerId: 'r-1',
            macAddress: 'aa:bb:cc:dd:ee:11',
            ipAddress: '10.5.50.11',
          }),
        (err: unknown) => err instanceof OperatorSubscriptionLockedError
      );
      assert.equal(fakeHotspot.users.size, 0);
      assert.equal(fakeHotspot.activeSessions.size, 0);
    }
  });

  test('startTrialSession blocks concurrent double-click race for the same MAC', async () => {
    let createCount = 0;
    let releaseHotspot!: () => void;
    const hotspotGate = new Promise<void>((resolve) => {
      releaseHotspot = resolve;
    });

    const slowHotspot = new FakeHotspot();
    const originalProvision = slowHotspot.provisionHotspotSession.bind(slowHotspot);
    slowHotspot.provisionHotspotSession = async (input) => {
      await hotspotGate;
      return originalProvision(input);
    };

    const mockPrisma: any = {
      router: {
        findUnique: async () => ({
          id: 'r-1',
          operatorId: 'op-1',
          host: '10.250.0.10',
          port: 8728,
          username: 'admin',
          password: 'pwd',
          isActive: true,
        }),
      },
      operator: {
        findUnique: async () => ({
          freeTrialEnabled: true,
          freeTrialDurationMinutes: 10,
          billingExempt: false,
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          subscriptionExpiresAt: new Date(Date.now() + 86_400_000),
          graceEndsAt: null,
        }),
      },
      session: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createCount++;
          return { id: `sess-${createCount}`, ...data };
        },
      },
    };

    const service = new SessionService(mockPrisma, () => slowHotspot);
    const first = service.startTrialSession({
      routerId: 'r-1',
      macAddress: 'AA:BB:CC:DD:EE:99',
      ipAddress: '10.5.50.99',
    });

    const second = service.startTrialSession({
      routerId: 'r-1',
      macAddress: 'aa-bb-cc-dd-ee-99',
      ipAddress: '10.5.50.99',
    });

    await assert.rejects(
      () => second,
      (err: unknown) => err instanceof TrialStartInProgressError
    );

    releaseHotspot();
    const firstResult = await first;
    assert.equal(firstResult.session.id, 'sess-1');
    assert.equal(createCount, 1);
    assert.equal(slowHotspot.users.size, 1);
  });

  test('startTrialSession rejects with TrialCooldownError when MAC used trial within 24 hours', async () => {
    const now = new Date();
    const startTime = new Date(now.getTime() - 4 * 60 * 60 * 1000);
    const mockSession = {
      id: 'sess-recent',
      macAddress: 'aa:bb:cc:dd:ee:ff',
      startTime,
      endTime: new Date(startTime.getTime() + 10 * 60 * 1000),
      status: 'EXPIRED',
      isTrial: true,
    };

    const mockPrisma: any = {
      router: {
        findUnique: async () => ({ id: 'r-1', host: '10.0.0.1', port: 8728, username: 'u', password: 'p', isActive: true }),
      },
      session: {
        findFirst: async () => mockSession,
      },
    };

    const service = new SessionService(mockPrisma);

    await assert.rejects(
      async () => {
        await service.startTrialSession({
          routerId: 'r-1',
          macAddress: 'aa:bb:cc:dd:ee:ff',
        });
      },
      (err: any) => {
        assert.ok(err instanceof TrialCooldownError);
        assert.ok(err.remainingHours === 19 || err.remainingHours === 20);
        assert.ok(err.remainingMinutes >= 0 && err.remainingMinutes <= 59);
        return true;
      }
    );
  });

  test('upgradeTrialSession transitions active trial in-place to paid plan', async () => {
    fakeHotspot.users.set('AA:BB:CC:DD:EE:FF', {
      username: 'AA:BB:CC:DD:EE:FF',
      password: '',
      profile: 'trial_10m',
      disabled: false,
    });
    fakeHotspot.seedActiveSession({
      sessionId: '*active-1',
      username: 'AA:BB:CC:DD:EE:FF',
      ipAddress: '192.168.88.50',
      macAddress: 'aa:bb:cc:dd:ee:ff',
      bytesIn: 100,
      bytesOut: 200,
      uptime: '5m',
    });

    const mockRouter = {
      id: 'r-1',
      host: '10.250.0.10',
      port: 8728,
      username: 'admin',
      password: 'pwd',
      isActive: true,
    };

    const mockPlan = {
      id: 'plan-3hours',
      name: '3 Hours Standard',
      duration: 3,
      speedLimit: '5Mbps',
      price: 50,
      isActive: true,
      routerId: 'r-1',
      router: mockRouter,
    };

    const initialStartTime = new Date(Date.now() - 5 * 60 * 1000);
    const trialEndTime = new Date(initialStartTime.getTime() + 10 * 60 * 1000);

    const mockTrialSession = {
      id: 'trial-sess-1',
      userId: null,
      planId: null,
      routerId: 'r-1',
      macAddress: 'aa:bb:cc:dd:ee:ff',
      sessionToken: 'trial_abc123',
      startTime: initialStartTime,
      endTime: trialEndTime,
      status: 'ACTIVE',
      isTrial: true,
      router: mockRouter,
    };

    let updatedData: any = null;

    const mockPrisma: any = {
      session: {
        findUnique: async ({ where }: any) => {
          if (where.id === 'trial-sess-1') return mockTrialSession;
          return null;
        },
        update: async ({ where, data }: any) => {
          updatedData = data;
          return {
            ...mockTrialSession,
            ...data,
          };
        },
      },
      plan: {
        findUnique: async ({ where }: any) => {
          if (where.id === 'plan-3hours') return mockPlan;
          return null;
        },
      },
      router: {
        findUnique: async () => mockRouter,
      },
    };

    const service = new SessionService(mockPrisma, hotspotFactory);
    const beforeUpgrade = Date.now();
    const result = await service.upgradeTrialSession('trial-sess-1', 'plan-3hours', 'user-paying-123');

    assert.equal(result.sessionToken, 'trial_abc123');

    assert.equal(updatedData.isTrial, false);
    assert.equal(updatedData.planId, 'plan-3hours');
    assert.equal(updatedData.userId, 'user-paying-123');
    assert.equal(updatedData.status, 'ACTIVE');

    const newEndMs = updatedData.endTime.getTime();
    const expectedEndMs = beforeUpgrade + 3 * 3600 * 1000;
    assert.ok(Math.abs(newEndMs - expectedEndMs) < 5000, 'endTime should be ~3 hours from upgrade time');

    assert.deepEqual(fakeHotspot.profiles.get('plan_plan-3hours'), {
      name: 'plan_plan-3hours',
      rateLimit: '5M/5M',
      sessionTimeout: '10800s',
    });
    assert.equal(fakeHotspot.users.get('AA:BB:CC:DD:EE:FF')?.profile, 'plan_plan-3hours');
    assert.equal(fakeHotspot.users.size, 1);
    assert.equal(fakeHotspot.rateLimits.get('AA:BB:CC:DD:EE:FF'), '5M/5M');
    assert.equal(fakeHotspot.activeSessions.has('*active-1'), true);
  });

  test('upgradeTrialSession disconnects and re-logins active MikroTik session when session has ipAddress', async () => {
    fakeHotspot.users.set('AA:BB:CC:DD:EE:80', {
      username: 'AA:BB:CC:DD:EE:80',
      password: '',
      profile: 'trial_10m',
      disabled: false,
    });
    fakeHotspot.seedActiveSession({
      sessionId: '*old-trial-active',
      username: 'AA:BB:CC:DD:EE:80',
      ipAddress: '10.5.50.80',
      macAddress: 'aa:bb:cc:dd:ee:80',
      bytesIn: 100,
      bytesOut: 200,
      uptime: '4m',
    });

    const mockRouter = {
      id: 'r-1',
      host: '10.250.0.10',
      port: 8728,
      username: 'admin',
      password: 'pwd',
      isActive: true,
    };

    const mockPlan = {
      id: 'plan-3hours',
      name: '3 Hours Standard',
      duration: 3,
      speedLimit: '5Mbps',
      price: 50,
      isActive: true,
      routerId: 'r-1',
      router: mockRouter,
    };

    const mockTrialSession = {
      id: 'trial-sess-relogin',
      userId: null,
      planId: null,
      routerId: 'r-1',
      macAddress: 'aa:bb:cc:dd:ee:80',
      ipAddress: '10.5.50.80',
      sessionToken: 'trial_relogin',
      startTime: new Date(Date.now() - 4 * 60 * 1000),
      endTime: new Date(Date.now() + 6 * 60 * 1000),
      status: 'ACTIVE',
      isTrial: true,
      router: mockRouter,
    };

    const mockPrisma: any = {
      session: {
        findUnique: async () => mockTrialSession,
        update: async ({ data }: any) => ({ ...mockTrialSession, ...data }),
      },
      plan: {
        findUnique: async () => mockPlan,
      },
      router: {
        findUnique: async () => mockRouter,
      },
    };

    const service = new SessionService(mockPrisma, hotspotFactory);
    await service.upgradeTrialSession('trial-sess-relogin', 'plan-3hours', 'user-1');

    assert.equal(fakeHotspot.activeSessions.has('*old-trial-active'), false);
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, 'AA:BB:CC:DD:EE:80');
    assert.equal(active[0].ipAddress, '10.5.50.80');
    assert.equal(active[0].macAddress, 'aa:bb:cc:dd:ee:80');
  });

  test('upgradeTrialSession leaves PostgreSQL session untouched when upgradeHotspotSession fails', async () => {
    fakeHotspot.setOperationError('upgradeHotspotSession', new Error('WireGuard tunnel unreachable'));

    const mockRouter = {
      id: 'r-1',
      host: '10.250.0.10',
      port: 8728,
      username: 'admin',
      password: 'pwd',
      isActive: true,
    };

    const mockPlan = {
      id: 'plan-3hours',
      name: '3 Hours Standard',
      duration: 3,
      speedLimit: '5Mbps',
      price: 50,
      isActive: true,
      routerId: 'r-1',
      router: mockRouter,
    };

    const mockTrialSession = {
      id: 'trial-sess-fail',
      userId: null,
      planId: null,
      routerId: 'r-1',
      macAddress: 'aa:bb:cc:dd:ee:81',
      ipAddress: '10.5.50.81',
      sessionToken: 'trial_fail',
      startTime: new Date(Date.now() - 4 * 60 * 1000),
      endTime: new Date(Date.now() + 6 * 60 * 1000),
      status: 'ACTIVE',
      isTrial: true,
      router: mockRouter,
    };

    let updateCalls = 0;
    const mockPrisma: any = {
      session: {
        findUnique: async () => mockTrialSession,
        update: async () => {
          updateCalls++;
          return mockTrialSession;
        },
      },
      plan: {
        findUnique: async () => mockPlan,
      },
      router: {
        findUnique: async () => mockRouter,
      },
    };

    const service = new SessionService(mockPrisma, hotspotFactory);
    await assert.rejects(
      () => service.upgradeTrialSession('trial-sess-fail', 'plan-3hours', 'user-1'),
      /WireGuard tunnel unreachable/
    );
    assert.equal(updateCalls, 0);
  });

  test('upgradeTrialSession throws if session is not an active trial', async () => {
    const mockPrisma: any = {
      session: {
        findUnique: async () => ({
          id: 'sess-already-paid',
          isTrial: false,
          status: 'ACTIVE',
        }),
      },
    };

    const service = new SessionService(mockPrisma);
    await assert.rejects(
      async () => {
        await service.upgradeTrialSession('sess-already-paid', 'plan-1');
      },
      /Session is not an active trial session/i
    );
  });

  test('upgraded trial session (wasTrial: true, isTrial: false) maintains 24h cooldown', async () => {
    const now = new Date();
    const startTime = new Date(now.getTime() - 1 * 60 * 60 * 1000);
    const mockUpgradedSession = {
      id: 'sess-upgraded',
      macAddress: '00:11:22:33:44:55',
      sessionToken: 'token_upgraded',
      planId: 'plan-paid',
      isTrial: false,
      wasTrial: true,
      startTime,
      endTime: new Date(now.getTime() + 5 * 60 * 60 * 1000),
      status: 'ACTIVE',
    };

    const mockPrisma: any = {
      session: {
        findFirst: async () => mockUpgradedSession,
      },
    };

    const service = new SessionService(mockPrisma);
    const status = await service.getTrialStatus('00:11:22:33:44:55');

    assert.equal(status.status, 'COOLDOWN');
    assert.equal(status.isEligible, false);
    assert.equal(status.inCooldown, true);
    assert.ok(status.remainingHours !== undefined && status.remainingHours >= 22);
  });
});
