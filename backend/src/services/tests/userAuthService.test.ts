import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { SessionService } from "../sessionService";
import { FakeHotspot } from "../hotspotClient";
import {
  UserAuthService,
  InvalidCredentialsError,
  InvalidTokenError,
  InactiveOrMissingUserError,
  AuthConfigurationError,
  UserNotFoundError,
} from "../userAuthService";

describe("UserAuthService", () => {
  const TEST_SECRET = "user_auth_service_test_secret";
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let service: UserAuthService;

  function setup(config = { jwtSecret: TEST_SECRET, jwtExpiresIn: "2h" }) {
    const mockPrisma = createMockPrisma();
    const hotspot = new FakeHotspot();
    const sessionService = new SessionService(mockPrisma, () => hotspot);
    const authService = new UserAuthService(mockPrisma, sessionService, config);
    return {
      prisma: mockPrisma,
      fakeHotspot: hotspot,
      sessionService,
      service: authService,
    };
  }

  beforeEach(() => {
    ({ prisma, fakeHotspot, service } = setup());
  });

  describe("adminLogin", () => {
    test("authenticates active ADMIN with valid password and issues JWT with configured expiry", async () => {
      const passwordHash = await bcrypt.hash("secret123", 4);
      const admin = await prisma.user.create({
        data: {
          email: "admin@majal.test",
          phone: "+254700000001",
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });

      const result = await service.adminLogin({
        email: "admin@majal.test",
        password: "secret123",
      });

      assert.deepEqual(result.user, {
        id: admin.id,
        email: "admin@majal.test",
        role: "OPERATOR",
        operatorId: null,
      });
      const decoded = jwt.verify(result.token, TEST_SECRET) as jwt.JwtPayload;
      assert.equal(decoded.userId, admin.id);
      assert.ok(
        typeof decoded.exp === "number" && typeof decoded.iat === "number"
      );
      assert.equal(decoded.exp! - decoded.iat!, 7200);
    });

    test("authenticates active SUPER_ADMIN with valid password", async () => {
      const passwordHash = await bcrypt.hash("superpass99", 4);
      const superAdmin = await prisma.user.create({
        data: {
          email: "super@majal.test",
          phone: "+254700000002",
          password: passwordHash,
          role: "PLATFORM_ADMIN",
          isActive: true,
        },
      });

      const result = await service.adminLogin({
        email: "super@majal.test",
        password: "superpass99",
      });

      assert.equal(result.user.id, superAdmin.id);
      assert.equal(result.user.role, "PLATFORM_ADMIN");
      const decoded = jwt.verify(result.token, TEST_SECRET) as jwt.JwtPayload;
      assert.equal(decoded.userId, superAdmin.id);
    });

    test("includes operatorName in adminLogin and getProfile when user belongs to an operator", async () => {
      const operator = await prisma.operator.create({
        data: {
          name: "Campus WiFi Hub",
          slug: "campus-wifi-hub",
          subscriptionStatus: "TRIAL",
        },
      });
      const passwordHash = await bcrypt.hash("secret123", 4);
      const operatorUser = await prisma.user.create({
        data: {
          email: "owner@campus.test",
          phone: "+2348011112222",
          password: passwordHash,
          role: "OPERATOR",
          operatorId: operator.id,
          isActive: true,
        },
      });

      const loginResult = await service.adminLogin({
        email: "owner@campus.test",
        password: "secret123",
      });
      assert.equal(loginResult.user.operatorName, "Campus WiFi Hub");

      const profile = await service.getProfile(operatorUser.id);
      assert.equal(profile?.operatorName, "Campus WiFi Hub");
    });

    test("rejects deactivated admin user even with valid password", async () => {
      const passwordHash = await bcrypt.hash("secret123", 4);
      await prisma.user.create({
        data: {
          email: "disabled@majal.test",
          phone: "+254700000003",
          password: passwordHash,
          role: "OPERATOR",
          isActive: false,
        },
      });

      await assert.rejects(
        () =>
          service.adminLogin({
            email: "disabled@majal.test",
            password: "secret123",
          }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test("rejects non-admin roles with InvalidCredentialsError", async () => {
      const passwordHash = await bcrypt.hash("secret123", 4);
      await prisma.user.create({
        data: {
          email: "customer@majal.test",
          phone: "+254700000004",
          password: passwordHash,
          role: "CUSTOMER",
          isActive: true,
        },
      });

      await assert.rejects(
        () =>
          service.adminLogin({
            email: "customer@majal.test",
            password: "secret123",
          }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test("rejects unknown email, wrong password, and admin without password", async () => {
      const passwordHash = await bcrypt.hash("correctpass", 4);
      await prisma.user.create({
        data: {
          email: "admin@majal.test",
          phone: "+254700000005",
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });
      await prisma.user.create({
        data: {
          email: "nopass@majal.test",
          phone: "+254700000006",
          password: null,
          role: "OPERATOR",
          isActive: true,
        },
      });

      await assert.rejects(
        () =>
          service.adminLogin({
            email: "missing@majal.test",
            password: "correctpass",
          }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
      await assert.rejects(
        () =>
          service.adminLogin({
            email: "admin@majal.test",
            password: "wrongpass",
          }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
      await assert.rejects(
        () =>
          service.adminLogin({
            email: "nopass@majal.test",
            password: "correctpass",
          }),
        (err: unknown) => err instanceof InvalidCredentialsError
      );
    });

    test("throws AuthConfigurationError when jwtSecret is missing", async () => {
      const unconfigured = new UserAuthService(prisma, undefined, {
        jwtSecret: "",
      });
      const passwordHash = await bcrypt.hash("secret123", 4);
      await prisma.user.create({
        data: {
          email: "admin@majal.test",
          phone: "+254700000007",
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });

      await assert.rejects(
        () =>
          unconfigured.adminLogin({
            email: "admin@majal.test",
            password: "secret123",
          }),
        (err: unknown) => err instanceof AuthConfigurationError
      );
    });
  });

  describe("verifyToken", () => {
    test("returns authenticated user for valid token and active user", async () => {
      const user = await prisma.user.create({
        data: {
          email: "active@majal.test",
          phone: "+254700000008",
          role: "OPERATOR",
          isActive: true,
        },
      });
      const token = jwt.sign({ userId: user.id }, TEST_SECRET, {
        expiresIn: "1h",
      });

      const authenticated = await service.verifyToken(token);

      assert.deepEqual(authenticated, {
        id: user.id,
        email: "active@majal.test",
        phone: "+254700000008",
        role: "OPERATOR",
        operatorId: null,
      });
    });

    test("throws InvalidTokenError for tampered or expired tokens", async () => {
      const user = await prisma.user.create({
        data: {
          phone: "+254700000009",
          role: "OPERATOR",
          isActive: true,
        },
      });
      const wrongSecretToken = jwt.sign({ userId: user.id }, "wrong_secret");
      const expiredToken = jwt.sign({ userId: user.id }, TEST_SECRET, {
        expiresIn: -10,
      });

      await assert.rejects(
        () => service.verifyToken(wrongSecretToken),
        (err: unknown) => err instanceof InvalidTokenError
      );
      await assert.rejects(
        () => service.verifyToken(expiredToken),
        (err: unknown) => err instanceof InvalidTokenError
      );
    });

    test("throws InactiveOrMissingUserError for deactivated or non-existent user", async () => {
      const inactiveUser = await prisma.user.create({
        data: {
          phone: "+254700000010",
          role: "OPERATOR",
          isActive: false,
        },
      });
      const inactiveToken = jwt.sign({ userId: inactiveUser.id }, TEST_SECRET);
      const missingToken = jwt.sign({ userId: "non-existent-id" }, TEST_SECRET);

      await assert.rejects(
        () => service.verifyToken(inactiveToken),
        (err: unknown) => err instanceof InactiveOrMissingUserError
      );
      await assert.rejects(
        () => service.verifyToken(missingToken),
        (err: unknown) => err instanceof InactiveOrMissingUserError
      );
    });

    test("throws AuthConfigurationError when jwtSecret is missing", async () => {
      const unconfigured = new UserAuthService(prisma, undefined, {
        jwtSecret: "",
      });

      await assert.rejects(
        () => unconfigured.verifyToken("any.token.here"),
        (err: unknown) => err instanceof AuthConfigurationError
      );
    });

    test("resolves lazy config at verification time rather than eagerly at construction time", async () => {
      let currentSecret: string | undefined = undefined;
      const lazyService = new UserAuthService(prisma, undefined, () => ({
        jwtSecret: currentSecret,
        jwtExpiresIn: "1h",
      }));
      const passwordHash = await bcrypt.hash("secret123", 4);
      const user = await prisma.user.create({
        data: {
          email: "lazy@majal.test",
          phone: "+254700000011",
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });

      currentSecret = "late_loaded_secret";
      const { token } = await lazyService.adminLogin({
        email: "lazy@majal.test",
        password: "secret123",
      });
      const verified = await lazyService.verifyToken(token);

      assert.equal(verified.id, user.id);
    });
  });

  describe("profile reads", () => {
    test("getProfile returns projected profile fields without password", async () => {
      const passwordHash = await bcrypt.hash("secret123", 4);
      const user = await prisma.user.create({
        data: {
          email: "profile@majal.test",
          phone: "+254700000012",
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });

      const profile = await service.getProfile(user.id);

      assert.ok(profile);
      assert.equal(profile.id, user.id);
      assert.equal(profile.email, "profile@majal.test");
      assert.equal(profile.phone, "+254700000012");
      assert.equal(profile.role, "OPERATOR");
      assert.ok(profile.createdAt instanceof Date);
      assert.equal((profile as any).password, undefined);
    });
  });

  describe("getUserMacBindings", () => {
    test("throws UserNotFoundError when user does not exist", async () => {
      await assert.rejects(
        () => service.getUserMacBindings("non-existent-user-id"),
        (err: unknown) => err instanceof UserNotFoundError
      );
    });

    test("normalizes and deduplicates mixed-format MAC addresses across sessions and payments", async () => {
      const user = await prisma.user.create({
        data: {
          phone: "+254700100001",
          role: "CUSTOMER",
          isActive: true,
        },
      });
      const plan = await prisma.plan.create({
        data: {
          operatorId: "op-1",
          name: "Daily",
          price: 100,
          duration: 24,
          dataLimit: "1GB",
          speedLimit: "5Mbps",
        },
      });

      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-mac-1",
          macAddress: "AA:BB:CC:DD:EE:FF",
          ipAddress: "10.0.0.10",
          routerId: "router-1",
          startTime: new Date("2026-02-01T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-mac-2",
          macAddress: "aa-bb-cc-dd-ee-ff",
          ipAddress: "10.0.0.10",
          routerId: "router-1",
          startTime: new Date("2026-02-01T09:00:00Z"),
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          amount: 100,
          macAddress: "AABB.CCDD.EEFF",
          createdAt: new Date("2026-02-01T08:00:00Z"),
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          amount: 100,
          macAddress: "112233445566",
          createdAt: new Date("2026-02-01T07:00:00Z"),
        },
      });

      const bindings = await service.getUserMacBindings(user.id);

      assert.equal(bindings.length, 2);
      assert.deepEqual(
        bindings.map((b) => b.macAddress),
        ["aa:bb:cc:dd:ee:ff", "11:22:33:44:55:66"]
      );
    });

    test("retains most recent lastSeen across sessions and payments while preserving latest session ipAddress and routerId", async () => {
      const user = await prisma.user.create({
        data: {
          phone: "+254700100002",
          role: "CUSTOMER",
          isActive: true,
        },
      });
      const plan = await prisma.plan.create({
        data: {
          operatorId: "op-1",
          name: "Hourly",
          price: 50,
          duration: 1,
          dataLimit: "500MB",
          speedLimit: "5Mbps",
        },
      });

      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-older-session",
          macAddress: "AA-BB-CC-11-22-33",
          ipAddress: "10.0.0.1",
          routerId: "router-old",
          startTime: new Date("2026-03-01T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-newer-session",
          macAddress: "aa:bb:cc:11:22:33",
          ipAddress: "10.0.0.2",
          routerId: "router-new",
          startTime: new Date("2026-03-01T12:00:00Z"),
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          amount: 50,
          macAddress: "aabb.cc11.2233",
          createdAt: new Date("2026-03-01T14:00:00Z"),
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          amount: 50,
          macAddress: "DE:AD:BE:EF:00:01",
          createdAt: new Date("2026-03-01T11:00:00Z"),
        },
      });

      const bindings = await service.getUserMacBindings(user.id);

      assert.equal(bindings.length, 2);
      assert.deepEqual(bindings[0], {
        macAddress: "aa:bb:cc:11:22:33",
        lastSeen: new Date("2026-03-01T14:00:00Z"),
        ipAddress: "10.0.0.2",
        routerId: "router-new",
      });
      assert.deepEqual(bindings[1], {
        macAddress: "de:ad:be:ef:00:01",
        lastSeen: new Date("2026-03-01T11:00:00Z"),
      });
    });

    test("handles invalid or blank macAddress strings safely without throwing", async () => {
      const user = await prisma.user.create({
        data: {
          phone: "+254700100003",
          role: "CUSTOMER",
          isActive: true,
        },
      });
      const plan = await prisma.plan.create({
        data: {
          operatorId: "op-1",
          name: "Weekly",
          price: 500,
          duration: 168,
          dataLimit: "10GB",
          speedLimit: "10Mbps",
        },
      });

      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-invalid-mac",
          macAddress: "not-a-valid-mac",
          ipAddress: "10.0.0.3",
          routerId: "router-1",
          startTime: new Date("2026-04-01T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          sessionToken: "tok-blank-mac",
          macAddress: "   ",
          startTime: new Date("2026-04-01T11:00:00Z"),
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          amount: 500,
          macAddress: "  CC-DD-EE-FF-00-11  ",
          createdAt: new Date("2026-04-01T12:00:00Z"),
        },
      });

      const bindings = await service.getUserMacBindings(user.id);

      assert.equal(bindings.length, 2);
      assert.deepEqual(
        bindings.map((b) => b.macAddress),
        ["cc:dd:ee:ff:00:11", "not-a-valid-mac"]
      );
    });
  });

  describe("listUsers", () => {
    test("paginates users and includes active sessions and session/payment counts", async () => {
      const plan = await prisma.plan.create({
        data: {
          operatorId: "op-1",
          name: "1hr",
          price: 20,
          duration: 1,
          dataLimit: "500MB",
          speedLimit: "5Mbps",
        },
      });
      const u1 = await prisma.user.create({
        data: {
          phone: "+254700001001",
          email: "alice@majal.test",
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      });
      const u2 = await prisma.user.create({
        data: {
          phone: "+254700001002",
          email: "bob@majal.test",
          createdAt: new Date("2026-01-02T00:00:00Z"),
        },
      });
      const u3 = await prisma.user.create({
        data: {
          phone: "+254700001003",
          email: "carol@majal.test",
          createdAt: new Date("2026-01-03T00:00:00Z"),
        },
      });

      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: u2.id,
          planId: plan.id,
          sessionToken: "u2-active",
          status: "ACTIVE",
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: u2.id,
          planId: plan.id,
          sessionToken: "u2-expired",
          status: "EXPIRED",
        },
      });
      await prisma.payment.create({
        data: {
          operatorId: "op-1",
          userId: u2.id,
          planId: plan.id,
          amount: 20,
          status: "COMPLETED",
        },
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
      assert.equal(page1.users[1].sessions[0].sessionToken, "u2-active");
      assert.deepEqual(page1.users[1]._count, { sessions: 2, payments: 1 });

      const page2 = await service.listUsers({ page: 2, limit: 2 });
      assert.equal(page2.users.length, 1);
      assert.equal(page2.users[0].id, u1.id);
    });

    test("searches users by phone or email", async () => {
      await prisma.user.create({
        data: { phone: "+254799111222", email: "alpha@majal.test" },
      });
      await prisma.user.create({
        data: { phone: "+254788333444", email: "beta@majal.test" },
      });

      const byPhone = await service.listUsers({ search: "799111" });
      assert.equal(byPhone.users.length, 1);
      assert.equal(byPhone.users[0].email, "alpha@majal.test");

      const byEmail = await service.listUsers({ search: "beta@" });
      assert.equal(byEmail.users.length, 1);
      assert.equal(byEmail.users[0].email, "beta@majal.test");
    });
  });

  describe("listUserSessions", () => {
    test("throws UserNotFoundError when user does not exist", async () => {
      await assert.rejects(
        () => service.listUserSessions("missing-user-id"),
        (err: unknown) => err instanceof UserNotFoundError
      );
    });

    test("returns only target user sessions ordered newest first with plan and router details", async () => {
      const user = await prisma.user.create({
        data: { phone: "+254700002001", role: "CUSTOMER", isActive: true },
      });
      const otherUser = await prisma.user.create({
        data: { phone: "+254700002002", role: "CUSTOMER", isActive: true },
      });
      const router = await prisma.router.create({
        data: {
          operatorId: "op-1",
          name: "Lobby Router",
          location: "Lobby",
          host: "10.0.0.1",
          username: "admin",
          password: "pw",
        },
      });
      const plan = await prisma.plan.create({
        data: {
          operatorId: "op-1",
          name: "2hr Express",
          price: 100,
          duration: 2,
          dataLimit: "2GB",
          speedLimit: "10Mbps",
          routerId: router.id,
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          routerId: router.id,
          sessionToken: "sess-older",
          status: "TERMINATED",
          startTime: new Date("2026-01-01T10:00:00Z"),
          endTime: new Date("2026-01-01T11:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          planId: plan.id,
          routerId: router.id,
          sessionToken: "sess-newer",
          status: "ACTIVE",
          startTime: new Date("2026-01-02T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: otherUser.id,
          sessionToken: "sess-other-user",
          status: "ACTIVE",
        },
      });

      const sessions = await service.listUserSessions(user.id);
      assert.equal(sessions.length, 2);
      assert.equal(sessions[0].sessionToken, "sess-newer");
      assert.equal(sessions[0].plan?.name, "2hr Express");
      assert.equal(sessions[0].router?.name, "Lobby Router");
      assert.equal(sessions[1].sessionToken, "sess-older");
    });
  });

  describe("terminateUserSessions", () => {
    test("throws UserNotFoundError when user does not exist", async () => {
      await assert.rejects(
        () => service.terminateUserSessions("missing-user-id"),
        (err: unknown) => err instanceof UserNotFoundError
      );
    });

    test("terminates active sessions in DB and FakeHotspot while leaving non-active sessions unchanged", async () => {
      const user = await prisma.user.create({
        data: { phone: "+254700003001", role: "CUSTOMER", isActive: true },
      });
      const router = await prisma.router.create({
        data: {
          operatorId: "op-1",
          name: "Main Router",
          location: "Hall",
          host: "10.0.0.2",
          username: "admin",
          password: "pw",
        },
      });
      fakeHotspot.users.set("active-tok-1", {
        username: "active-tok-1",
        password: "active-tok-1",
        profile: "plan_1",
        disabled: false,
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          routerId: router.id,
          sessionToken: "active-tok-1",
          status: "ACTIVE",
          startTime: new Date("2026-01-02T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          sessionToken: "expired-tok-1",
          status: "EXPIRED",
          startTime: new Date("2026-01-01T10:00:00Z"),
        },
      });

      const result = await service.terminateUserSessions(user.id);
      assert.deepEqual(result, { terminatedCount: 1 });
      assert.equal(fakeHotspot.users.has("active-tok-1"), false);

      const sessions = await service.listUserSessions(user.id);
      const activeAfter = sessions.find(
        (s) => s.sessionToken === "active-tok-1"
      );
      const expiredAfter = sessions.find(
        (s) => s.sessionToken === "expired-tok-1"
      );
      assert.equal(activeAfter?.status, "TERMINATED");
      assert.equal(expiredAfter?.status, "EXPIRED");
    });
  });

  describe("toggleUserActive", () => {
    test("throws UserNotFoundError when user does not exist", async () => {
      await assert.rejects(
        () => service.toggleUserActive("missing-user-id"),
        (err: unknown) => err instanceof UserNotFoundError
      );
    });

    test("deactivating an active user flips isActive to false and terminates active sessions via SessionService", async () => {
      const user = await prisma.user.create({
        data: { phone: "+254700004001", role: "CUSTOMER", isActive: true },
      });
      const router = await prisma.router.create({
        data: {
          operatorId: "op-1",
          name: "Killswitch Router",
          location: "Gate",
          host: "10.0.0.3",
          username: "admin",
          password: "pw",
        },
      });
      fakeHotspot.users.set("killswitch-tok-1", {
        username: "killswitch-tok-1",
        password: "killswitch-tok-1",
        profile: "plan_1",
        disabled: false,
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          routerId: router.id,
          sessionToken: "killswitch-tok-1",
          status: "ACTIVE",
          startTime: new Date("2026-01-02T10:00:00Z"),
        },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          sessionToken: "killswitch-expired-1",
          status: "EXPIRED",
          startTime: new Date("2026-01-01T10:00:00Z"),
        },
      });

      const result = await service.toggleUserActive(user.id);

      assert.equal(result.isActive, false);
      assert.equal(result.user.isActive, false);
      assert.equal(result.terminatedCount, 1);
      assert.equal(fakeHotspot.users.has("killswitch-tok-1"), false);

      const sessions = await service.listUserSessions(user.id);
      assert.equal(
        sessions.find((s) => s.sessionToken === "killswitch-tok-1")?.status,
        "TERMINATED"
      );
      assert.equal(
        sessions.find((s) => s.sessionToken === "killswitch-expired-1")?.status,
        "EXPIRED"
      );
    });

    test("reactivating an inactive user flips isActive to true without altering historical sessions", async () => {
      const user = await prisma.user.create({
        data: { phone: "+254700004002", role: "CUSTOMER", isActive: false },
      });
      await prisma.session.create({
        data: {
          operatorId: "op-1",
          userId: user.id,
          sessionToken: "historical-terminated",
          status: "TERMINATED",
        },
      });

      const result = await service.toggleUserActive(user.id);

      assert.equal(result.isActive, true);
      assert.equal(result.user.isActive, true);
      assert.equal(result.terminatedCount, 0);

      const sessions = await service.listUserSessions(user.id);
      assert.equal(
        sessions.find((s) => s.sessionToken === "historical-terminated")
          ?.status,
        "TERMINATED"
      );
    });
  });
});
