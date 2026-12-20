import type { User } from "../../types";
import type {
  AdminAuthModule,
  AdminAuthModuleOptions,
  AdminAuthSnapshot,
} from "./types";

const DEFAULT_VERIFICATION_TTL_MS = 5 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isUnauthorizedOrForbiddenError(error: unknown): boolean {
  if (!isRecord(error) && !(error instanceof Error)) {
    return false;
  }
  const status = (error as { status?: unknown }).status;
  return status === 401 || status === 403;
}

function readErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error || isRecord(error)) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") {
      const trimmed = message.trim();
      if (trimmed !== "") {
        return trimmed;
      }
    }
  }
  return fallback;
}

function isAdminRole(role: User["role"] | undefined): boolean {
  return (
    role === "OPERATOR" ||
    role === "PLATFORM_ADMIN" ||
    role === "ADMIN" ||
    role === "SUPER_ADMIN"
  );
}

function buildSnapshot(user: User | null, loading: boolean): AdminAuthSnapshot {
  return {
    user,
    loading,
    isAuthenticated: user !== null,
    isAdmin: user !== null && isAdminRole(user.role),
  };
}

function parseCachedUser(raw: string): User | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return null;
    }
    if (typeof parsed.id !== "string" || parsed.id.trim() === "") {
      return null;
    }
    if (typeof parsed.role !== "string" || parsed.role.trim() === "") {
      return null;
    }
    return parsed as unknown as User;
  } catch {
    return null;
  }
}

function parseVerificationTimestamp(raw: string | null): number | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function createAdminAuthModule(
  options: AdminAuthModuleOptions
): AdminAuthModule {
  const { transport, storage, clock } = options;
  const verificationTtlMs =
    options.verificationTtlMs ?? DEFAULT_VERIFICATION_TTL_MS;

  let snapshot: AdminAuthSnapshot = buildSnapshot(null, true);
  let currentToken: string | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();

  function commit(user: User | null, loading: boolean): void {
    if (snapshot.user === user && snapshot.loading === loading) {
      return;
    }
    snapshot = buildSnapshot(user, loading);
    for (const listener of listeners) {
      listener();
    }
  }

  function resetAuthState(clearStorage: boolean): void {
    if (clearStorage) {
      storage.clear();
    }
    currentToken = null;
    commit(null, false);
  }

  function signOutAndClearStorage(): void {
    generation += 1;
    resetAuthState(true);
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async initialize() {
      const requestGen = ++generation;
      const { token, userJson, lastVerifiedRaw } = storage.read();
      const hasAnyKey =
        token !== null || userJson !== null || lastVerifiedRaw !== null;
      const hasToken = typeof token === "string" && token.trim() !== "";
      const hasUserJson =
        typeof userJson === "string" && userJson.trim() !== "";

      if (!hasToken || !hasUserJson) {
        resetAuthState(hasAnyKey);
        return;
      }

      const cachedUser = parseCachedUser(userJson);
      if (!cachedUser) {
        resetAuthState(true);
        return;
      }

      currentToken = token;
      const lastVerified = parseVerificationTimestamp(lastVerifiedRaw);
      const now = clock.now();
      if (lastVerified !== null && now - lastVerified <= verificationTtlMs) {
        commit(cachedUser, false);
        return;
      }

      commit(cachedUser, true);

      try {
        const profile = await transport.getProfile();
        if (requestGen !== generation) {
          return;
        }
        storage.write({
          token,
          userJson: JSON.stringify(profile),
          lastVerifiedRaw: String(clock.now()),
        });
        commit(profile, false);
      } catch (error: unknown) {
        if (requestGen !== generation) {
          return;
        }
        if (isUnauthorizedOrForbiddenError(error)) {
          resetAuthState(true);
          return;
        }
        commit(cachedUser, false);
      }
    },

    async refreshProfile() {
      const token = currentToken;
      if (!token) {
        return;
      }

      const requestGen = ++generation;
      try {
        const profile = await transport.getProfile();
        if (requestGen !== generation) {
          return;
        }
        storage.write({
          token,
          userJson: JSON.stringify(profile),
          lastVerifiedRaw: String(clock.now()),
        });
        commit(profile, false);
      } catch (error: unknown) {
        if (requestGen !== generation) {
          return;
        }
        if (isUnauthorizedOrForbiddenError(error)) {
          resetAuthState(true);
        }
      }
    },

    async login(email, password) {
      try {
        const { user, token } = await transport.login({ email, password });
        generation += 1;
        storage.write({
          token,
          userJson: JSON.stringify(user),
          lastVerifiedRaw: String(clock.now()),
        });
        currentToken = token;
        commit(user, false);
        return { success: true };
      } catch (error: unknown) {
        return {
          success: false,
          error: readErrorMessage(error, "Login failed"),
        };
      }
    },

    async signup(input) {
      if (!transport.signup) {
        return { success: false, error: "Signup not supported" };
      }
      try {
        const { user, operator, token } = await transport.signup(input);
        const hydratedUser: User =
          !user.operatorName && operator?.name
            ? { ...user, operatorName: operator.name }
            : user;
        generation += 1;
        storage.write({
          token,
          userJson: JSON.stringify(hydratedUser),
          lastVerifiedRaw: String(clock.now()),
        });
        currentToken = token;
        commit(hydratedUser, false);
        return { success: true };
      } catch (error: unknown) {
        return {
          success: false,
          error: readErrorMessage(error, "Signup failed"),
        };
      }
    },

    async forgotPassword(email) {
      if (!transport.forgotPassword) {
        return { success: false, error: "Password reset not supported" };
      }
      try {
        const result = await transport.forgotPassword(email);
        return {
          success: true,
          message:
            result.message ||
            "If an account exists for that email, a password reset link has been sent.",
        };
      } catch (error: unknown) {
        return {
          success: false,
          error: readErrorMessage(error, "Failed to send reset link"),
        };
      }
    },

    async resetPassword(token, password) {
      if (!transport.resetPassword) {
        return { success: false, error: "Password reset not supported" };
      }
      try {
        const result = await transport.resetPassword(token, password);
        return {
          success: true,
          message: result.message || "Password reset successful",
        };
      } catch (error: unknown) {
        return {
          success: false,
          error: readErrorMessage(error, "Failed to reset password"),
        };
      }
    },

    logout() {
      signOutAndClearStorage();
    },

    getToken() {
      return currentToken;
    },

    handleUnauthorized() {
      signOutAndClearStorage();
    },
  };
}
