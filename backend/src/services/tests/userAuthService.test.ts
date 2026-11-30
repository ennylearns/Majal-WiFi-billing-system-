import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import {
  UserAuthService,
  InvalidCredentialsError,
  InvalidTokenError,
  InactiveOrMissingUserError,
  AuthConfigurationError,
  UserNotFoundError,
  UserSessionCollaborator,
} from '../userAuthService';

describe('UserAuthService', () => {
  const TEST_SECRET = 'user_auth_service_test_secret';
  let prisma: MockPrismaClient;
  let service: UserAuthService;

  beforeEach(() => {
    prisma = createMockPrisma();
    service = new UserAuthService(prisma, undefined, {
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: '2h',
    });
  });

  describe('adminLogin', () => {
    test('authenticates active ADMIN with valid password and issues JWT with configured expiry', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      const admin = await prisma.user.create({
        data: {
          email: 'admin@majal.test',
          phone: '+254700000001',
          password: passwordHash,
          firstName: 'Ada',
          lastName: 'Lovelace',
          role: 'ADMIN',
          isActive: true,
        },
      });

      const result = await service.adminLogin({
        email: 'admin@majal.test',
        password: 'secret123',
      });

      assert.deepEqual(result.user, {
        id: admin.id,
        email: 'admin@majal.test',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: 'ADMIN',
      });
      const decoded = jwt.verify(result.token, TEST_SECRET) as jwt.JwtPayload;
      assert.equal(decoded.userId, admin.id);
      assert.ok(typeof decoded.exp === 'number' && typeof decoded.iat === 'number');
      assert.equal(decoded.exp! - decoded.iat!, 7200);
    });

    test('authenticates active SUPER_ADMIN with valid password', async () => {
      const passwordHash = await bcrypt.hash('superpass99', 4);
      const superAdmin = await prisma.user.create({
        data: {
          email: 'super@majal.test',
          phone: '+254700000002',
          password: passwordHash,
          firstName: 'Grace',
          lastName: 'Hopper',
          role: 'SUPER_ADMIN',
          isActive: true,
        },
      });

      const result = await service.adminLogin({
        email: 'super@majal.test',
        password: 'superpass99',
      });

      assert.equal(result.user.id, superAdmin.id);
      assert.equal(result.user.role, 'SUPER_ADMIN');
      const decoded = jwt.verify(result.token, TEST_SECRET) as jwt.JwtPayload;
      assert.equal(decoded.userId, superAdmin.id);
    });

    test('rejects deactivated admin user even with valid password', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      await prisma.user.create({
        data: {
          email: 'disabled@majal.test',
          phone: '+254700000003',
          password: passwordHash,
          role: 'ADMIN',
          isActive: false,
        },
      });

      await assert.rejects(
        () => service.adminLogin({ email: 'disabled@majal.test', password: 'secret123' }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test('rejects non-admin roles with InvalidCredentialsError', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      await prisma.user.create({
        data: {
          email: 'customer@majal.test',
          phone: '+254700000004',
          password: passwordHash,
          role: 'CUSTOMER',
          isActive: true,
        },
      });

      await assert.rejects(
        () => service.adminLogin({ email: 'customer@majal.test', password: 'secret123' }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test('rejects unknown email, wrong password, and admin without password', async () => {
      const passwordHash = await bcrypt.hash('correctpass', 4);
      await prisma.user.create({
        data: {
          email: 'admin@majal.test',
          phone: '+254700000005',
          password: passwordHash,
          role: 'ADMIN',
          isActive: true,
        },
      });
      await prisma.user.create({
        data: {
          email: 'nopass@majal.test',
          phone: '+254700000006',
          password: null,
          role: 'ADMIN',
          isActive: true,
        },
      });

      await assert.rejects(
        () => service.adminLogin({ email: 'missing@majal.test', password: 'correctpass' }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
      await assert.rejects(
        () => service.adminLogin({ email: 'admin@majal.test', password: 'wrongpass' }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
      await assert.rejects(
        () => service.adminLogin({ email: 'nopass@majal.test', password: 'correctpass' }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test('throws AuthConfigurationError when jwtSecret is missing', async () => {
      const unconfigured = new UserAuthService(prisma, undefined, { jwtSecret: '' });
      const passwordHash = await bcrypt.hash('secret123', 4);
      await prisma.user.create({
        data: {
          email: 'admin@majal.test',
          phone: '+254700000007',
          password: passwordHash,
          role: 'ADMIN',
          isActive: true,
        },
      });

      await assert.rejects(
        () => unconfigured.adminLogin({ email: 'admin@majal.test', password: 'secret123' }),
        (err: unknown) => err instanceof AuthConfigurationError
      );
    });
  });

  describe('verifyToken', () => {
    test('returns authenticated user for valid token and active user', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'active@majal.test',
          phone: '+254700000008',
          role: 'ADMIN',
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET, { expiresIn: '1h' });

      const authenticated = await service.verifyToken(token);

      assert.deepEqual(authenticated, {
        id: user.id,
        email: 'active@majal.test',
        phone: '+254700000008',
        role: 'ADMIN',
      });
    });

    test('throws InvalidTokenError for tampered or expired tokens', async () => {
      const user = await prisma.user.create({
        data: {
          phone: '+254700000009',
          role: 'ADMIN',
          isActive: true,
        },
      });
      const wrongSecretToken = jwt.sign({ userId: user.id }, 'wrong_secret');
      const expiredToken = jwt.sign({ userId: user.id }, TEST_SECRET, { expiresIn: -10 });

      await assert.rejects(
        () => service.verifyToken(wrongSecretToken),
        (err: unknown) => err instanceof InvalidTokenError
      );
      await assert.rejects(
        () => service.verifyToken(expiredToken),
        (err: unknown) => err instanceof InvalidTokenError
      );
    });

    test('throws InactiveOrMissingUserError for deactivated or non-existent user', async () => {
      const inactiveUser = await prisma.user.create({
        data: {
          phone: '+254700000010',
          role: 'ADMIN',
          isActive: false,
        },
      });
      const inactiveToken = jwt.sign({ userId: inactiveUser.id }, TEST_SECRET);
      const missingToken = jwt.sign({ userId: 'non-existent-id' }, TEST_SECRET);

      await assert.rejects(
        () => service.verifyToken(inactiveToken),
        (err: unknown) => err instanceof InactiveOrMissingUserError
      );
      await assert.rejects(
        () => service.verifyToken(missingToken),
        (err: unknown) => err instanceof InactiveOrMissingUserError
      );
    });

    test('throws AuthConfigurationError when jwtSecret is missing', async () => {
      const unconfigured = new UserAuthService(prisma, undefined, { jwtSecret: '' });

      await assert.rejects(
        () => unconfigured.verifyToken('any.token.here'),
        (err: unknown) => err instanceof AuthConfigurationError
      );
    });

    test('resolves lazy config at verification time rather than eagerly at construction time', async () => {
      let currentSecret: string | undefined;
      const lazyService = new UserAuthService(prisma, undefined, () => ({
        jwtSecret: currentSecret,
        jwtExpiresIn: '1h',
      }));
      const user = await prisma.user.create({
        data: {
          phone: '+254700000011',
          role: 'ADMIN',
          isActive: true,
        },
      });

      currentSecret = 'late_loaded_secret';
      const token = lazyService.issueToken(user.id);
      const verified = await lazyService.verifyToken(token);

      assert.equal(verified.id, user.id);
    });
  });

  describe('profile reads and updates', () => {
    test('getProfile returns projected profile fields without password', async () => {
      const passwordHash = await bcrypt.hash('secret123', 4);
      const user = await prisma.user.create({
        data: {
          email: 'profile@majal.test',
          phone: '+254700000012',
          password: passwordHash,
          firstName: 'Linus',
          lastName: 'Torvalds',
          role: 'ADMIN',
          isActive: true,
        },
      });

      const profile = await service.getProfile(user.id);

      assert.ok(profile);
      assert.equal(profile.id, user.id);
      assert.equal(profile.email, 'profile@majal.test');
      assert.equal(profile.phone, '+254700000012');
      assert.equal(profile.firstName, 'Linus');
      assert.equal(profile.lastName, 'Torvalds');
      assert.equal(profile.role, 'ADMIN');
      assert.ok(profile.createdAt instanceof Date);
      assert.equal((profile as any).password, undefined);
    });

    test('updateProfile updates specified fields and preserves omitted fields', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'old@majal.test',
          phone: '+254700000013',
          firstName: 'OldFirst',
          lastName: 'OldLast',
          role: 'ADMIN',
          isActive: true,
        },
      });

      const updated = await service.updateProfile(user.id, {
        firstName: 'NewFirst',
        email: 'new@majal.test',
      });

      assert.deepEqual(updated, {
        id: user.id,
        email: 'new@majal.test',
        phone: '+254700000013',
        firstName: 'NewFirst',
        lastName: 'OldLast',
        role: 'ADMIN',
      });

      const fetched = await service.getProfile(user.id);
      assert.equal(fetched?.firstName, 'NewFirst');
      assert.equal(fetched?.lastName, 'OldLast');
      assert.equal(fetched?.email, 'new@majal.test');
    });
  });

  describe('sessionCollaborator seam', () => {
    test('accepts optional UserSessionCollaborator in constructor', () => {
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => [],
        terminateActiveSessions: async () => 0,
      };
      const withCollaborator = new UserAuthService(prisma, collaborator, {
        jwtSecret: TEST_SECRET,
      });
      assert.ok(withCollaborator instanceof UserAuthService);
    });
  });

  describe('listUsers', () => {
    test('paginates users, converts active session dataUsed to Number, and includes session/payment counts', async () => {
      const plan = await prisma.plan.create({
        data: { name: '1hr', price: 20, duration: 1, dataLimit: '500MB', speedLimit: '5Mbps' },
      });
      const u1 = await prisma.user.create({
        data: {
          phone: '+254700001001',
          email: 'alice@majal.test',
          firstName: 'Alice',
          lastName: 'Wonder',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      });
      const u2 = await prisma.user.create({
        data: {
          phone: '+254700001002',
          email: 'bob@majal.test',
          firstName: 'Bob',
          lastName: 'Builder',
          createdAt: new Date('2026-01-02T00:00:00Z'),
        },
      });
      const u3 = await prisma.user.create({
        data: {
          phone: '+254700001003',
          email: 'carol@majal.test',
          firstName: 'Carol',
          lastName: 'Danvers',
          createdAt: new Date('2026-01-03T00:00:00Z'),
        },
      });

      await prisma.session.create({
        data: {
          userId: u2.id,
          planId: plan.id,
          sessionToken: 'u2-active',
          status: 'ACTIVE',
          dataUsed: BigInt(4096),
        },
      });
      await prisma.session.create({
        data: {
          userId: u2.id,
          planId: plan.id,
          sessionToken: 'u2-expired',
          status: 'EXPIRED',
          dataUsed: BigInt(1000),
        },
      });
      await prisma.payment.create({
        data: { userId: u2.id, planId: plan.id, amount: 20, status: 'COMPLETED' },
      });

      const page1 = await service.listUsers({ page: 1, limit: 2 });
      assert.equal(page1.pagination.page, 1);
      assert.equal(page1.pagination.limit, 2);
      assert.equal(page1.pagination.total, 3);
      assert.equal(page1.pagination.pages, 2);
      assert.equal(page1.users.length, 2);
      assert.equal(page1.users[0].id, u3.id);
      assert.equal(page1.users[1].id, u2.id);
      assert.equal(page1.users[1].sessions.length, 1);
      assert.equal(page1.users[1].sessions[0].dataUsed, 4096);
      assert.equal(typeof page1.users[1].sessions[0].dataUsed, 'number');
      assert.deepEqual(page1.users[1]._count, { sessions: 2, payments: 1 });

      const page2 = await service.listUsers({ page: 2, limit: 2 });
      assert.equal(page2.users.length, 1);
      assert.equal(page2.users[0].id, u1.id);
    });

    test('searches users by phone, email, firstName, or lastName', async () => {
      await prisma.user.create({
        data: { phone: '+254799111222', email: 'alpha@majal.test', firstName: 'Alpha', lastName: 'One' },
      });
      await prisma.user.create({
        data: { phone: '+254788333444', email: 'beta@majal.test', firstName: 'Beta', lastName: 'Two' },
      });

      const byPhone = await service.listUsers({ search: '799111' });
      assert.equal(byPhone.users.length, 1);
      assert.equal(byPhone.users[0].firstName, 'Alpha');

      const byEmail = await service.listUsers({ search: 'beta@' });
      assert.equal(byEmail.users.length, 1);
      assert.equal(byEmail.users[0].firstName, 'Beta');

      const byFirst = await service.listUsers({ search: 'alpha' });
      assert.equal(byFirst.users.length, 1);
      assert.equal(byFirst.users[0].firstName, 'Alpha');

      const byLast = await service.listUsers({ search: 'Two' });
      assert.equal(byLast.users.length, 1);
      assert.equal(byLast.users[0].firstName, 'Beta');
    });
  });

  describe('listUserSessions', () => {
    test('throws UserNotFoundError when user does not exist without calling collaborator', async () => {
      let collaboratorCalled = false;
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => {
          collaboratorCalled = true;
          return [];
        },
        terminateActiveSessions: async () => 0,
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      await assert.rejects(
        () => svc.listUserSessions('missing-user-id'),
        (err: unknown) => err instanceof UserNotFoundError
      );
      assert.equal(collaboratorCalled, false);
    });

    test('delegates session lookup to sessionCollaborator when user exists', async () => {
      const user = await prisma.user.create({
        data: { phone: '+254700002001', role: 'CUSTOMER', isActive: true },
      });
      const expectedSessions = [{ id: 'sess-1', status: 'ACTIVE', dataUsed: 128 }];
      let receivedUserId: string | null = null;
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async (uid: string) => {
          receivedUserId = uid;
          return expectedSessions;
        },
        terminateActiveSessions: async () => 0,
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      const sessions = await svc.listUserSessions(user.id);
      assert.equal(receivedUserId, user.id);
      assert.deepEqual(sessions, expectedSessions);
    });
  });

  describe('terminateUserSessions', () => {
    test('throws UserNotFoundError when user does not exist without calling collaborator', async () => {
      let collaboratorCalled = false;
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => [],
        terminateActiveSessions: async () => {
          collaboratorCalled = true;
          return 0;
        },
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      await assert.rejects(
        () => svc.terminateUserSessions('missing-user-id'),
        (err: unknown) => err instanceof UserNotFoundError
      );
      assert.equal(collaboratorCalled, false);
    });

    test('delegates active session termination to sessionCollaborator and returns terminatedCount', async () => {
      const user = await prisma.user.create({
        data: { phone: '+254700003001', role: 'CUSTOMER', isActive: true },
      });
      let receivedUserId: string | null = null;
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => [],
        terminateActiveSessions: async (uid: string) => {
          receivedUserId = uid;
          return 3;
        },
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      const result = await svc.terminateUserSessions(user.id);
      assert.equal(receivedUserId, user.id);
      assert.deepEqual(result, { terminatedCount: 3 });
    });
  });

  describe('toggleUserActive', () => {
    test('throws UserNotFoundError when user does not exist', async () => {
      await assert.rejects(
        () => service.toggleUserActive('missing-user-id'),
        (err: unknown) => err instanceof UserNotFoundError
      );
    });

    test('deactivating an active user flips isActive to false and triggers session kill-switch via collaborator', async () => {
      const user = await prisma.user.create({
        data: { phone: '+254700004001', role: 'CUSTOMER', isActive: true },
      });
      const terminateCalls: string[] = [];
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => [],
        terminateActiveSessions: async (uid: string) => {
          terminateCalls.push(uid);
          return 2;
        },
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      const result = await svc.toggleUserActive(user.id);

      assert.equal(result.isActive, false);
      assert.equal(result.user.isActive, false);
      assert.equal(result.terminatedCount, 2);
      assert.deepEqual(terminateCalls, [user.id]);
      const inDb = await prisma.user.findUnique({ where: { id: user.id } });
      assert.equal(inDb?.isActive, false);
    });

    test('reactivating an inactive user flips isActive to true without calling terminateActiveSessions or altering historical sessions', async () => {
      const user = await prisma.user.create({
        data: { phone: '+254700004002', role: 'CUSTOMER', isActive: false },
      });
      const historical = await prisma.session.create({
        data: {
          userId: user.id,
          sessionToken: 'historical-terminated',
          status: 'TERMINATED',
        },
      });
      const terminateCalls: string[] = [];
      const collaborator: UserSessionCollaborator = {
        listUserSessions: async () => [],
        terminateActiveSessions: async (uid: string) => {
          terminateCalls.push(uid);
          return 0;
        },
      };
      const svc = new UserAuthService(prisma, collaborator, { jwtSecret: TEST_SECRET });

      const result = await svc.toggleUserActive(user.id);

      assert.equal(result.isActive, true);
      assert.equal(result.user.isActive, true);
      assert.equal(result.terminatedCount, 0);
      assert.deepEqual(terminateCalls, []);
      const sessionInDb = await prisma.session.findUnique({ where: { id: historical.id } });
      assert.equal(sessionInDb?.status, 'TERMINATED');
    });
  });
});
