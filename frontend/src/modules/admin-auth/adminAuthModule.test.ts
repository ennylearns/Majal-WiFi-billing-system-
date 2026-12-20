import { describe, expect, it, vi } from "vitest";
import type { User } from "../../types";
import { createAdminAuthModule } from "./adminAuthModule";
import type {
  AdminAuthClock,
  AdminAuthStorage,
  AdminAuthStorageRecord,
  AdminAuthStorageWriteInput,
  AdminAuthTransport,
} from "./types";

function makeStatusError(
  status: number,
  message: string
): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "admin@majalisp.com",
    phone: "0712345678",
    role: "ADMIN",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function createFakeStorage(
  initial: Partial<AdminAuthStorageRecord> = {}
): AdminAuthStorage & {
  state: () => AdminAuthStorageRecord;
  writeCount: () => number;
  clearCount: () => number;
} {
  let current: AdminAuthStorageRecord = {
    token: initial.token ?? null,
    userJson: initial.userJson ?? null,
    lastVerifiedRaw: initial.lastVerifiedRaw ?? null,
  };
  let writes = 0;
  let clears = 0;

  return {
    read() {
      return { ...current };
    },
    write(record: AdminAuthStorageWriteInput) {
      writes += 1;
      current = {
        token: record.token,
        userJson: record.userJson,
        lastVerifiedRaw: record.lastVerifiedRaw,
      };
    },
    clear() {
      clears += 1;
      current = {
        token: null,
        userJson: null,
        lastVerifiedRaw: null,
      };
    },
    state() {
      return { ...current };
    },
    writeCount() {
      return writes;
    },
    clearCount() {
      return clears;
    },
  };
}

function createFakeClock(initialNow = 1_700_000_000_000): AdminAuthClock & {
  advance(ms: number): void;
  set(ms: number): void;
} {
  let currentNow = initialNow;
  return {
    now() {
      return currentNow;
    },
    advance(ms: number) {
      currentNow += ms;
    },
    set(ms: number) {
      currentNow = ms;
    },
  };
}

function createFakeTransport(
  overrides: Partial<AdminAuthTransport> = {}
): AdminAuthTransport {
  return {
    login: vi.fn(async () => {
      throw new Error("login not stubbed");
    }),
    getProfile: vi.fn(async () => {
      throw new Error("getProfile not stubbed");
    }),
    ...overrides,
  };
}

describe("adminAuthModule", () => {
  it("starts loading with referentially stable snapshot and signs out cleanly when storage is empty", async () => {
    const storage = createFakeStorage();
    const clock = createFakeClock();
    const transport = createFakeTransport();
    const auth = createAdminAuthModule({ transport, storage, clock });

    const initial = auth.getSnapshot();
    expect(initial).toEqual({
      user: null,
      loading: true,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(auth.getSnapshot()).toBe(initial);
    expect(auth.getToken()).toBeNull();

    const listener = vi.fn();
    const unsubscribe = auth.subscribe(listener);

    await auth.initialize();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(auth.getToken()).toBeNull();
    expect(storage.clearCount()).toBe(0);
    expect(transport.getProfile).not.toHaveBeenCalled();

    unsubscribe();
  });

  it("hydrates cached user within 5-minute TTL without calling getProfile and derives isAdmin by role", async () => {
    const clock = createFakeClock(1_700_000_300_000);
    const superAdmin = makeUser({ id: "sa-1", role: "SUPER_ADMIN" });
    const storage = createFakeStorage({
      token: "jwt-sa",
      userJson: JSON.stringify(superAdmin),
      lastVerifiedRaw: String(1_700_000_000_000),
    });
    const transport = createFakeTransport();
    const auth = createAdminAuthModule({ transport, storage, clock });

    await auth.initialize();

    expect(transport.getProfile).not.toHaveBeenCalled();
    expect(auth.getSnapshot()).toEqual({
      user: superAdmin,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    });
    expect(auth.getToken()).toBe("jwt-sa");

    const operatorUser = makeUser({
      id: "op-1",
      role: "OPERATOR",
      operatorId: "op-tenant-1",
    });
    const platformAdmin = makeUser({
      id: "pa-1",
      role: "PLATFORM_ADMIN",
      operatorId: null,
    });
    const operatorAuth = createAdminAuthModule({
      transport: createFakeTransport(),
      storage: createFakeStorage({
        token: "jwt-op",
        userJson: JSON.stringify(operatorUser),
        lastVerifiedRaw: String(1_700_000_000_000),
      }),
      clock,
    });
    await operatorAuth.initialize();
    expect(operatorAuth.getSnapshot().isAdmin).toBe(true);

    const platformAuth = createAdminAuthModule({
      transport: createFakeTransport(),
      storage: createFakeStorage({
        token: "jwt-pa",
        userJson: JSON.stringify(platformAdmin),
        lastVerifiedRaw: String(1_700_000_000_000),
      }),
      clock,
    });
    await platformAuth.initialize();
    expect(platformAuth.getSnapshot().isAdmin).toBe(true);

    const customer = makeUser({ id: "cust-1", role: "CUSTOMER" });
    const customerStorage = createFakeStorage({
      token: "jwt-cust",
      userJson: JSON.stringify(customer),
      lastVerifiedRaw: String(1_700_000_300_000),
    });
    const customerAuth = createAdminAuthModule({
      transport: createFakeTransport(),
      storage: customerStorage,
      clock,
    });

    await customerAuth.initialize();

    expect(customerAuth.getSnapshot()).toEqual({
      user: customer,
      loading: false,
      isAuthenticated: true,
      isAdmin: false,
    });
  });

  it("clears all three keys atomically on malformed user JSON or partial key pairs", async () => {
    const cases: Array<Partial<AdminAuthStorageRecord>> = [
      {
        token: "tok-1",
        userJson: "{not-valid-json",
        lastVerifiedRaw: "1700000000000",
      },
      { token: "tok-1", userJson: "null", lastVerifiedRaw: "1700000000000" },
      {
        token: "tok-1",
        userJson: '{"email":"only@email.com"}',
        lastVerifiedRaw: "1700000000000",
      },
      { token: "tok-only", userJson: null, lastVerifiedRaw: "1700000000000" },
      {
        token: null,
        userJson: JSON.stringify(makeUser()),
        lastVerifiedRaw: "1700000000000",
      },
      {
        token: "   ",
        userJson: JSON.stringify(makeUser()),
        lastVerifiedRaw: "1700000000000",
      },
      { token: "tok-1", userJson: "   ", lastVerifiedRaw: "1700000000000" },
      { token: null, userJson: null, lastVerifiedRaw: "1700000000000" },
    ];

    for (const initial of cases) {
      const storage = createFakeStorage(initial);
      const transport = createFakeTransport();
      const auth = createAdminAuthModule({
        transport,
        storage,
        clock: createFakeClock(),
      });

      await auth.initialize();

      expect(storage.clearCount()).toBe(1);
      expect(storage.state()).toEqual({
        token: null,
        userJson: null,
        lastVerifiedRaw: null,
      });
      expect(auth.getSnapshot()).toEqual({
        user: null,
        loading: false,
        isAuthenticated: false,
        isAdmin: false,
      });
      expect(auth.getToken()).toBeNull();
      expect(transport.getProfile).not.toHaveBeenCalled();
    }
  });

  it("hydrates cached user immediately and refreshes profile when verification timestamp is stale, missing, or non-numeric", async () => {
    const cachedUser = makeUser({ email: "cached@majalisp.com" });
    const freshUser = makeUser({ email: "refreshed@majalisp.com" });

    for (const lastVerifiedRaw of [
      String(1_700_000_000_000),
      null,
      "invalid-ts",
      "123abc",
    ]) {
      const clock = createFakeClock(1_700_000_300_001);
      const storage = createFakeStorage({
        token: "jwt-1",
        userJson: JSON.stringify(cachedUser),
        lastVerifiedRaw,
      });

      let resolveProfile!: (user: User) => void;
      const transport = createFakeTransport({
        getProfile: vi.fn(
          () =>
            new Promise<User>((resolve) => {
              resolveProfile = resolve;
            })
        ),
      });

      const auth = createAdminAuthModule({ transport, storage, clock });
      const initPromise = auth.initialize();

      expect(auth.getSnapshot()).toEqual({
        user: cachedUser,
        loading: true,
        isAuthenticated: true,
        isAdmin: true,
      });
      expect(auth.getToken()).toBe("jwt-1");
      expect(transport.getProfile).toHaveBeenCalledTimes(1);

      clock.advance(500);
      resolveProfile(freshUser);
      await initPromise;

      expect(auth.getSnapshot()).toEqual({
        user: freshUser,
        loading: false,
        isAuthenticated: true,
        isAdmin: true,
      });
      expect(storage.state()).toEqual({
        token: "jwt-1",
        userJson: JSON.stringify(freshUser),
        lastVerifiedRaw: String(1_700_000_300_501),
      });
    }
  });

  it("clears storage and signs out on 401 or 403 during re-verification but preserves cached user on network or 5xx errors", async () => {
    const cachedUser = makeUser();

    for (const status of [401, 403]) {
      const storage = createFakeStorage({
        token: "jwt-expired",
        userJson: JSON.stringify(cachedUser),
        lastVerifiedRaw: "0",
      });
      const transport = createFakeTransport({
        getProfile: vi.fn(async () => {
          throw makeStatusError(status, "Rejected");
        }),
      });
      const auth = createAdminAuthModule({
        transport,
        storage,
        clock: createFakeClock(),
      });

      await auth.initialize();

      expect(storage.clearCount()).toBe(1);
      expect(storage.state()).toEqual({
        token: null,
        userJson: null,
        lastVerifiedRaw: null,
      });
      expect(auth.getSnapshot()).toEqual({
        user: null,
        loading: false,
        isAuthenticated: false,
        isAdmin: false,
      });
      expect(auth.getToken()).toBeNull();
    }

    for (const error of [
      new Error("Network Error"),
      makeStatusError(503, "Service unavailable"),
    ]) {
      const storage = createFakeStorage({
        token: "jwt-valid",
        userJson: JSON.stringify(cachedUser),
        lastVerifiedRaw: "0",
      });
      const transport = createFakeTransport({
        getProfile: vi.fn(async () => {
          throw error;
        }),
      });
      const auth = createAdminAuthModule({
        transport,
        storage,
        clock: createFakeClock(),
      });

      await auth.initialize();

      expect(storage.clearCount()).toBe(0);
      expect(storage.state().token).toBe("jwt-valid");
      expect(auth.getSnapshot()).toEqual({
        user: cachedUser,
        loading: false,
        isAuthenticated: true,
        isAdmin: true,
      });
      expect(auth.getToken()).toBe("jwt-valid");
    }
  });

  it("persists auth state atomically on login success and leaves storage and state untouched on login failure", async () => {
    const adminUser = makeUser({ id: "admin-9", role: "ADMIN" });
    const clock = createFakeClock(1_700_005_000_000);
    const storage = createFakeStorage();
    let failNext = false;
    const transport = createFakeTransport({
      login: vi.fn(async (credentials) => {
        if (failNext) {
          throw makeStatusError(401, "Invalid credentials");
        }
        return {
          user: adminUser,
          token: `jwt-for-${credentials.email}`,
        };
      }),
    });

    const auth = createAdminAuthModule({ transport, storage, clock });
    await auth.initialize();

    const listener = vi.fn();
    auth.subscribe(listener);

    failNext = true;
    const failedOutcome = await auth.login("admin@majalisp.com", "wrong");
    expect(failedOutcome).toEqual({
      success: false,
      error: "Invalid credentials",
    });
    expect(storage.writeCount()).toBe(0);
    expect(auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(auth.getToken()).toBeNull();
    expect(listener).not.toHaveBeenCalled();

    failNext = false;
    const okOutcome = await auth.login("admin@majalisp.com", "secret");
    expect(okOutcome).toEqual({ success: true });
    expect(storage.writeCount()).toBe(1);
    expect(storage.state()).toEqual({
      token: "jwt-for-admin@majalisp.com",
      userJson: JSON.stringify(adminUser),
      lastVerifiedRaw: String(1_700_005_000_000),
    });
    expect(auth.getSnapshot()).toEqual({
      user: adminUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    });
    expect(auth.getToken()).toBe("jwt-for-admin@majalisp.com");
    expect(listener).toHaveBeenCalledTimes(1);

    failNext = true;
    const failedWhileSignedIn = await auth.login("other@majalisp.com", "bad");
    expect(failedWhileSignedIn).toEqual({
      success: false,
      error: "Invalid credentials",
    });
    expect(storage.state().token).toBe("jwt-for-admin@majalisp.com");
    expect(auth.getSnapshot().user).toEqual(adminUser);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("clears storage and notifies subscribers idempotently on logout and handleUnauthorized", async () => {
    const adminUser = makeUser();
    const clock = createFakeClock();
    const storage = createFakeStorage({
      token: "jwt-1",
      userJson: JSON.stringify(adminUser),
      lastVerifiedRaw: String(clock.now()),
    });
    const auth = createAdminAuthModule({
      transport: createFakeTransport(),
      storage,
      clock,
    });

    await auth.initialize();
    const listener = vi.fn();
    auth.subscribe(listener);

    auth.logout();

    expect(storage.clearCount()).toBe(1);
    expect(storage.state()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });
    expect(auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(auth.getToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);

    auth.logout();
    expect(listener).toHaveBeenCalledTimes(1);

    await auth.initialize();
    const loginStorage = createFakeStorage({
      token: "jwt-2",
      userJson: JSON.stringify(adminUser),
      lastVerifiedRaw: String(clock.now()),
    });
    const auth2 = createAdminAuthModule({
      transport: createFakeTransport(),
      storage: loginStorage,
      clock,
    });
    await auth2.initialize();
    const listener2 = vi.fn();
    auth2.subscribe(listener2);

    auth2.handleUnauthorized();
    expect(loginStorage.clearCount()).toBe(1);
    expect(loginStorage.state()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });
    expect(auth2.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(auth2.getToken()).toBeNull();
    expect(listener2).toHaveBeenCalledTimes(1);

    auth2.handleUnauthorized();
    expect(listener2).toHaveBeenCalledTimes(1);
  });

  it("discards stale in-flight initialize responses and errors when logout, handleUnauthorized, or login ran first", async () => {
    const oldUser = makeUser({ id: "old-1", email: "old@majalisp.com" });
    const refreshedOldUser = makeUser({
      id: "old-1",
      email: "stale@majalisp.com",
    });
    const newUser = makeUser({
      id: "new-2",
      email: "fresh@majalisp.com",
      role: "SUPER_ADMIN",
    });

    const makePendingModule = () => {
      let resolveProfile!: (user: User) => void;
      let rejectProfile!: (error: unknown) => void;
      const clock = createFakeClock(1_700_010_000_000);
      const storage = createFakeStorage({
        token: "old-token",
        userJson: JSON.stringify(oldUser),
        lastVerifiedRaw: "0",
      });
      const transport = createFakeTransport({
        login: vi.fn(async () => ({ user: newUser, token: "new-token" })),
        getProfile: vi.fn(
          () =>
            new Promise<User>((resolve, reject) => {
              resolveProfile = resolve;
              rejectProfile = reject;
            })
        ),
      });
      const auth = createAdminAuthModule({ transport, storage, clock });
      return {
        auth,
        storage,
        resolveProfile: () => resolveProfile(refreshedOldUser),
        rejectProfile: (err: unknown) => rejectProfile(err),
      };
    };

    const logoutCase = makePendingModule();
    const logoutInit = logoutCase.auth.initialize();
    logoutCase.auth.logout();
    logoutCase.resolveProfile();
    await logoutInit;
    expect(logoutCase.auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(logoutCase.auth.getToken()).toBeNull();
    expect(logoutCase.storage.state()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });

    const unauthCase = makePendingModule();
    const unauthInit = unauthCase.auth.initialize();
    unauthCase.auth.handleUnauthorized();
    unauthCase.rejectProfile(new Error("Network Error"));
    await unauthInit;
    expect(unauthCase.auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });
    expect(unauthCase.auth.getToken()).toBeNull();

    const loginResolveCase = makePendingModule();
    const loginInit1 = loginResolveCase.auth.initialize();
    await loginResolveCase.auth.login("super@majalisp.com", "pw");
    loginResolveCase.resolveProfile();
    await loginInit1;
    expect(loginResolveCase.auth.getSnapshot()).toEqual({
      user: newUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    });
    expect(loginResolveCase.auth.getToken()).toBe("new-token");
    expect(loginResolveCase.storage.state()).toEqual({
      token: "new-token",
      userJson: JSON.stringify(newUser),
      lastVerifiedRaw: String(1_700_010_000_000),
    });

    const loginRejectCase = makePendingModule();
    const loginInit2 = loginRejectCase.auth.initialize();
    await loginRejectCase.auth.login("super@majalisp.com", "pw");
    loginRejectCase.rejectProfile(makeStatusError(401, "Old token expired"));
    await loginInit2;
    expect(loginRejectCase.auth.getSnapshot()).toEqual({
      user: newUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    });
    expect(loginRejectCase.auth.getToken()).toBe("new-token");
    expect(loginRejectCase.storage.state().token).toBe("new-token");
  });

  it("respects custom verificationTtlMs option", async () => {
    const user = makeUser();
    const clock = createFakeClock(10_000);
    const storage = createFakeStorage({
      token: "jwt-ttl",
      userJson: JSON.stringify(user),
      lastVerifiedRaw: "9000",
    });
    const transport = createFakeTransport({
      getProfile: vi.fn(async () => user),
    });

    const freshAuth = createAdminAuthModule({
      transport,
      storage,
      clock,
      verificationTtlMs: 1000,
    });
    await freshAuth.initialize();
    expect(transport.getProfile).not.toHaveBeenCalled();

    clock.advance(1);
    const staleAuth = createAdminAuthModule({
      transport,
      storage,
      clock,
      verificationTtlMs: 1000,
    });
    await staleAuth.initialize();
    expect(transport.getProfile).toHaveBeenCalledTimes(1);
  });

  it("handles plain-object status and message errors without relying on HttpError class", async () => {
    const cachedUser = makeUser();
    const storage = createFakeStorage({
      token: "jwt-stale",
      userJson: JSON.stringify(cachedUser),
      lastVerifiedRaw: "0",
    });
    const transport = createFakeTransport({
      getProfile: vi.fn(async () => {
        throw { status: 403, message: "Forbidden" };
      }),
      login: vi
        .fn()
        .mockRejectedValueOnce({ message: "  Account locked  " })
        .mockRejectedValueOnce({ message: "   " })
        .mockRejectedValueOnce(null),
    });

    const auth = createAdminAuthModule({
      transport,
      storage,
      clock: createFakeClock(),
    });

    await auth.initialize();
    expect(storage.clearCount()).toBe(1);
    expect(auth.getToken()).toBeNull();
    expect(auth.getSnapshot()).toEqual({
      user: null,
      loading: false,
      isAuthenticated: false,
      isAdmin: false,
    });

    expect(await auth.login("admin@majalisp.com", "pw")).toEqual({
      success: false,
      error: "Account locked",
    });
    expect(await auth.login("admin@majalisp.com", "pw")).toEqual({
      success: false,
      error: "Login failed",
    });
    expect(await auth.login("admin@majalisp.com", "pw")).toEqual({
      success: false,
      error: "Login failed",
    });
  });

  it("signs up a new operator, persists session immediately, and leaves storage untouched on failure", async () => {
    const operatorUser = makeUser({
      id: "op-user-1",
      email: "owner@campus.ng",
      role: "OPERATOR",
      operatorId: "op-1",
    });
    const clock = createFakeClock(1_700_020_000_000);
    const storage = createFakeStorage();
    let failNext = true;
    const transport = createFakeTransport({
      signup: vi.fn(async () => {
        if (failNext) {
          throw makeStatusError(409, "Email already registered");
        }
        return {
          user: operatorUser,
          operator: {
            id: "op-1",
            name: "Campus WiFi",
            slug: "campus-wifi",
            subscriptionStatus: "TRIAL",
            trialEndsAt: "2026-06-08T00:00:00.000Z",
          },
          token: "jwt-signup-1",
        };
      }),
    });

    const auth = createAdminAuthModule({ transport, storage, clock });
    await auth.initialize();

    const listener = vi.fn();
    auth.subscribe(listener);

    const failed = await auth.signup({
      businessName: "Campus WiFi",
      email: "owner@campus.ng",
      phone: "+2348012345678",
      password: "password123",
    });
    expect(failed).toEqual({
      success: false,
      error: "Email already registered",
    });
    expect(storage.writeCount()).toBe(0);
    expect(auth.getToken()).toBeNull();
    expect(listener).not.toHaveBeenCalled();

    failNext = false;
    const succeeded = await auth.signup({
      businessName: "Campus WiFi",
      email: "owner@campus.ng",
      phone: "+2348012345678",
      password: "password123",
    });
    const expectedOperatorUser = {
      ...operatorUser,
      operatorName: "Campus WiFi",
    };
    expect(succeeded).toEqual({ success: true });
    expect(storage.writeCount()).toBe(1);
    expect(storage.state()).toEqual({
      token: "jwt-signup-1",
      userJson: JSON.stringify(expectedOperatorUser),
      lastVerifiedRaw: String(1_700_020_000_000),
    });
    expect(auth.getToken()).toBe("jwt-signup-1");
    expect(auth.getSnapshot()).toEqual({
      user: expectedOperatorUser,
      loading: false,
      isAuthenticated: true,
      isAdmin: true,
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("handles forgotPassword and resetPassword outcomes, default messages, and errors", async () => {
    const transport = createFakeTransport({
      forgotPassword: vi
        .fn()
        .mockResolvedValueOnce({ message: "Reset link sent" })
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(makeStatusError(429, "Too many requests")),
      resetPassword: vi
        .fn()
        .mockResolvedValueOnce({ message: "Password updated" })
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(
          makeStatusError(400, "Invalid or expired reset token")
        ),
    });

    const auth = createAdminAuthModule({
      transport,
      storage: createFakeStorage(),
      clock: createFakeClock(),
    });
    await auth.initialize();

    await expect(auth.forgotPassword("owner@campus.ng")).resolves.toEqual({
      success: true,
      message: "Reset link sent",
    });
    await expect(auth.forgotPassword("owner@campus.ng")).resolves.toEqual({
      success: true,
      message:
        "If an account exists for that email, a password reset link has been sent.",
    });
    await expect(auth.forgotPassword("owner@campus.ng")).resolves.toEqual({
      success: false,
      error: "Too many requests",
    });

    await expect(
      auth.resetPassword("valid-token", "newPass123")
    ).resolves.toEqual({
      success: true,
      message: "Password updated",
    });
    await expect(
      auth.resetPassword("valid-token", "newPass123")
    ).resolves.toEqual({
      success: true,
      message: "Password reset successful",
    });
    await expect(auth.resetPassword("expired", "newPass123")).resolves.toEqual({
      success: false,
      error: "Invalid or expired reset token",
    });
  });

  it("refreshProfile bypasses the 5-minute TTL cache and updates subscriptionStatus immediately", async () => {
    const lockedUser = makeUser({ subscriptionStatus: "SOFT_LOCKED" });
    const activeUser = makeUser({ subscriptionStatus: "ACTIVE" });
    const clock = createFakeClock(1_700_030_000_000);
    const storage = createFakeStorage({
      token: "jwt-refresh-1",
      userJson: JSON.stringify(lockedUser),
      lastVerifiedRaw: String(1_700_030_000_000),
    });
    const transport = createFakeTransport({
      getProfile: vi.fn().mockResolvedValue(activeUser),
    });

    const auth = createAdminAuthModule({ transport, storage, clock });
    await auth.initialize();
    expect(auth.getSnapshot().user?.subscriptionStatus).toBe("SOFT_LOCKED");
    expect(transport.getProfile).not.toHaveBeenCalled();

    clock.advance(5_000);
    await auth.refreshProfile();

    expect(transport.getProfile).toHaveBeenCalledTimes(1);
    expect(auth.getSnapshot().user?.subscriptionStatus).toBe("ACTIVE");
    expect(storage.state().userJson).toBe(JSON.stringify(activeUser));
  });
});
