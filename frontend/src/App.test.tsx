import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import toast from "react-hot-toast";
import App from "./App";
import { useAuth } from "./hooks/useAuth";
import { createRuntime } from "./runtime";
import type {
  AdminAuthStorage,
  AdminAuthStorageRecord,
  AdminAuthStorageWriteInput,
} from "./modules/admin-auth";
import type {
  HttpTransport,
  HttpTransportRequest,
  HttpTransportResponse,
} from "./modules/http";
import type { User } from "./types";

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const NOW_MS = 1_700_000_000_000;

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    phone: "1234567890",
    email: "admin@majalisp.com",
    role: "ADMIN",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function createFakeStorage(
  initial: Partial<AdminAuthStorageRecord> = {}
): AdminAuthStorage & {
  snapshot: () => AdminAuthStorageRecord;
} {
  let current: AdminAuthStorageRecord = {
    token: initial.token ?? null,
    userJson: initial.userJson ?? null,
    lastVerifiedRaw: initial.lastVerifiedRaw ?? null,
  };
  return {
    read() {
      return { ...current };
    },
    write(record: AdminAuthStorageWriteInput) {
      current = {
        token: record.token,
        userJson: record.userJson,
        lastVerifiedRaw: record.lastVerifiedRaw,
      };
    },
    clear() {
      current = {
        token: null,
        userJson: null,
        lastVerifiedRaw: null,
      };
    },
    snapshot() {
      return { ...current };
    },
  };
}

function createAppHarness(
  options: {
    initialStorage?: Partial<AdminAuthStorageRecord>;
    responder?: (
      request: HttpTransportRequest
    ) => Promise<HttpTransportResponse> | HttpTransportResponse;
  } = {}
) {
  const requests: HttpTransportRequest[] = [];
  const storage = createFakeStorage(options.initialStorage);

  const defaultResponder = async (
    request: HttpTransportRequest
  ): Promise<HttpTransportResponse> => {
    if (request.method === "GET" && request.url === "/admin/dashboard") {
      return {
        status: 200,
        data: {
          success: true,
          data: {
            totalRevenue: 1000,
            todayRevenue: 100,
            activeSessions: 5,
            totalSessions: 20,
            totalUsers: 10,
            activeUsers: 8,
          },
        },
      };
    }
    if (request.method === "GET" && request.url === "/admin/payments") {
      return {
        status: 200,
        data: {
          success: true,
          data: {
            payments: [],
            pagination: { page: 1, limit: 5, total: 0, pages: 0 },
          },
        },
      };
    }
    if (request.method === "GET" && request.url === "/admin/health") {
      return {
        status: 200,
        data: {
          postgres: { status: "ok", message: "Connected" },
          bachs: { status: "ok", message: "Configured" },
          wireguard: { status: "ok", message: "Interface active" },
        },
      };
    }
    return { status: 404, data: { error: "Not found" } };
  };

  const transport: HttpTransport = async (request) => {
    requests.push(request);
    if (options.responder) {
      return options.responder(request);
    }
    return defaultResponder(request);
  };

  const runtime = createRuntime({
    transport,
    storage,
    clock: { now: () => NOW_MS },
  });

  return { runtime, storage, requests, defaultResponder };
}

describe("Admin Auth App Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("transitions from login to admin dashboard without infinite redirect loop", async () => {
    const adminUser = makeUser();
    const { runtime, storage, requests, defaultResponder } = createAppHarness({
      responder: async (request) => {
        if (request.method === "POST" && request.url === "/auth/admin/login") {
          return {
            status: 200,
            data: {
              success: true,
              data: { token: "test-token", user: adminUser },
            },
          };
        }
        return defaultResponder(request);
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "admin@majalisp.com" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "admin123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText(/Majal ISP/i)).toBeInTheDocument();
    });

    expect(storage.snapshot().token).toBe("test-token");
    expect(
      requests.find((r) => r.url === "/admin/dashboard")?.headers?.Authorization
    ).toBe("Bearer test-token");
  });

  it("displays backend error inline without reloading when login fails with 401", async () => {
    const { runtime } = createAppHarness({
      responder: async (request) => {
        if (request.method === "POST" && request.url === "/auth/admin/login") {
          return {
            status: 401,
            data: { success: false, error: "Invalid admin credentials" },
          };
        }
        return { status: 404, data: { error: "Not found" } };
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "admin@majalisp.com" },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: "wrong-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText("Invalid admin credentials")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /sign in/i })
    ).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith("Invalid admin credentials");
  });

  it("signs out from admin dashboard, clears storage, and navigates to /admin/login", async () => {
    const adminUser = makeUser();
    const { runtime, storage } = createAppHarness({
      initialStorage: {
        token: "existing-token",
        userJson: JSON.stringify(adminUser),
        lastVerifiedRaw: String(NOW_MS),
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign out/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
    expect(storage.snapshot()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });
  });

  it("redirects unauthenticated user accessing /admin to /admin/login", async () => {
    const { runtime } = createAppHarness();

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
  });

  it("clears auth storage and redirects to /admin/login when stale profile check returns 401", async () => {
    const { runtime, storage } = createAppHarness({
      initialStorage: {
        token: "expired-token",
        userJson: JSON.stringify(makeUser()),
        lastVerifiedRaw: "0",
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/auth/me") {
          return {
            status: 401,
            data: { success: false, error: "Token expired" },
          };
        }
        return { status: 404, data: { error: "Not found" } };
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
    expect(storage.snapshot()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });
  });

  it("clears auth storage and redirects reactively to /admin/login without page reload when a protected admin call returns 401", async () => {
    const initialHref = window.location.href;
    const { runtime, storage } = createAppHarness({
      initialStorage: {
        token: "revoked-token",
        userJson: JSON.stringify(makeUser()),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/admin/dashboard") {
          return {
            status: 401,
            data: { success: false, error: "Token revoked" },
          };
        }
        return { status: 200, data: { success: true, data: {} } };
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
    expect(storage.snapshot()).toEqual({
      token: null,
      userJson: null,
      lastVerifiedRaw: null,
    });
    expect(window.location.href).toBe(initialHref);
  });

  it("redirects authenticated admin accessing /admin/login to /admin", async () => {
    const { runtime } = createAppHarness({
      initialStorage: {
        token: "existing-token",
        userJson: JSON.stringify(makeUser({ role: "SUPER_ADMIN" })),
        lastVerifiedRaw: String(NOW_MS),
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Majal ISP/i)).toBeInTheDocument();
    });
  });

  it("enforces isAdmin guards so a cached CUSTOMER user stays on /admin/login and is redirected away from /admin", async () => {
    const customer = makeUser({ id: "cust-1", role: "CUSTOMER" });

    const loginHarness = createAppHarness({
      initialStorage: {
        token: "customer-token",
        userJson: JSON.stringify(customer),
        lastVerifiedRaw: String(NOW_MS),
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin/login"]}>
        <App runtime={loginHarness.runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/Majal ISP/i)).not.toBeInTheDocument();

    unmount();

    const adminHarness = createAppHarness({
      initialStorage: {
        token: "customer-token",
        userJson: JSON.stringify(customer),
        lastVerifiedRaw: String(NOW_MS),
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={adminHarness.runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign in/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/Majal ISP/i)).not.toBeInTheDocument();
  });

  it("surfaces HttpError.message in toast when loading dashboard stats fails", async () => {
    const { runtime } = createAppHarness({
      initialStorage: {
        token: "existing-token",
        userJson: JSON.stringify(makeUser()),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/admin/dashboard") {
          return {
            status: 500,
            data: { success: false, error: "Database unavailable" },
          };
        }
        if (request.method === "GET" && request.url === "/admin/payments") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                payments: [],
                pagination: { page: 1, limit: 5, total: 0, pages: 0 },
              },
            },
          };
        }
        return {
          status: 200,
          data: {
            postgres: { status: "ok", message: "Connected" },
            bachs: { status: "ok", message: "Configured" },
            wireguard: { status: "ok", message: "Interface active" },
          },
        };
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Database unavailable");
    });
  });

  it("throws when useAuth is called outside AuthProvider", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    function ConsumerOutsideProvider() {
      useAuth();
      return null;
    }

    try {
      expect(() => render(<ConsumerOutsideProvider />)).toThrow(
        "useAuth must be used within an AuthProvider"
      );
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("intercepts HTTP 402 SUBSCRIPTION_LOCKED on AdminDashboard and routes directly to Settings Billing tab", async () => {
    const adminUser = makeUser({ role: "OPERATOR", operatorId: "op-1" });
    const { runtime, defaultResponder } = createAppHarness({
      initialStorage: {
        token: "locked-token",
        userJson: JSON.stringify(adminUser),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/admin/dashboard") {
          return {
            status: 402,
            data: {
              success: false,
              code: "SUBSCRIPTION_LOCKED",
              error: "Subscription expired. Renew to restore dashboard access.",
            },
          };
        }
        if (request.method === "GET" && request.url === "/admin/billing") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                operatorId: "op-1",
                status: "SOFT_LOCKED",
                billingExempt: false,
                subscriptionStatus: "SOFT_LOCKED",
                trialEndsAt: "2026-06-08T00:00:00.000Z",
                subscriptionExpiresAt: null,
                graceEndsAt: "2026-06-11T00:00:00.000Z",
                routerCount: 1,
                maxRouters: 5,
                priceNgn: 8000,
                periodDays: 30,
                payments: [],
              },
            },
          };
        }
        if (request.method === "GET" && request.url === "/admin/settings") {
          return {
            status: 402,
            data: {
              success: false,
              code: "SUBSCRIPTION_LOCKED",
              error: "Subscription expired.",
            },
          };
        }
        return defaultResponder(request);
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("SOFT_LOCKED")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /renew ₦8,000 \/ 30 days/i })
      ).toBeInTheDocument();
    });
  });

  it("redirects SOFT_LOCKED operator on /admin/settings without ?tab=billing to /admin/settings?tab=billing", async () => {
    const lockedUser = makeUser({
      role: "OPERATOR",
      operatorId: "op-1",
      subscriptionStatus: "SOFT_LOCKED",
    });
    const { runtime, defaultResponder } = createAppHarness({
      initialStorage: {
        token: "locked-token",
        userJson: JSON.stringify(lockedUser),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/admin/billing") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                operatorId: "op-1",
                status: "SOFT_LOCKED",
                billingExempt: false,
                subscriptionStatus: "SOFT_LOCKED",
                trialEndsAt: "2026-06-08T00:00:00.000Z",
                subscriptionExpiresAt: null,
                graceEndsAt: "2026-06-11T00:00:00.000Z",
                routerCount: 1,
                maxRouters: 5,
                priceNgn: 8000,
                periodDays: 30,
                payments: [],
              },
            },
          };
        }
        if (request.method === "GET" && request.url === "/admin/settings") {
          return {
            status: 402,
            data: {
              success: false,
              code: "SUBSCRIPTION_LOCKED",
              error: "Subscription expired.",
            },
          };
        }
        return defaultResponder(request);
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/settings"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("SOFT_LOCKED")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /renew ₦8,000 \/ 30 days/i })
      ).toBeInTheDocument();
    });
  });

  it("hides /admin/operators tab from OPERATOR and shows it only to PLATFORM_ADMIN", async () => {
    const operatorUser = makeUser({ role: "OPERATOR", operatorId: "op-1" });
    const operatorHarness = createAppHarness({
      initialStorage: {
        token: "op-token",
        userJson: JSON.stringify(operatorUser),
        lastVerifiedRaw: String(NOW_MS),
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App runtime={operatorHarness.runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: /^overview$/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("link", { name: /^operators$/i })
    ).not.toBeInTheDocument();
    unmount();

    const platformUser = makeUser({ role: "PLATFORM_ADMIN", operatorId: null });
    const platformHarness = createAppHarness({
      initialStorage: {
        token: "platform-token",
        userJson: JSON.stringify(platformUser),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/platform/operators") {
          return {
            status: 200,
            data: {
              success: true,
              data: [
                {
                  id: "op-1",
                  name: "Majal ISP",
                  slug: "majal",
                  billingExempt: true,
                  maxRouters: 5,
                  routerCount: 1,
                  subscriptionStatus: "EXEMPT",
                  rawSubscriptionStatus: "ACTIVE",
                  trialEndsAt: null,
                  subscriptionExpiresAt: null,
                  graceEndsAt: null,
                  expiryDate: null,
                  totalPaymentVolume: 12000,
                  createdAt: "2026-06-01T00:00:00.000Z",
                  updatedAt: "2026-06-01T00:00:00.000Z",
                },
              ],
            },
          };
        }
        return platformHarness.defaultResponder(request);
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/operators"]}>
        <App runtime={platformHarness.runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: /^operators$/i })
      ).toBeInTheDocument();
      expect(screen.getByText("Majal ISP")).toBeInTheDocument();
    });
  });

  it("displays operator business name next to logo in admin nav and updates it after saving settings", async () => {
    let currentOperatorName = "Campus WiFi Hub";
    const operatorUser = makeUser({
      role: "OPERATOR",
      operatorId: "op-1",
      operatorName: currentOperatorName,
    });

    const { runtime, defaultResponder } = createAppHarness({
      initialStorage: {
        token: "op-token",
        userJson: JSON.stringify(operatorUser),
        lastVerifiedRaw: String(NOW_MS),
      },
      responder: async (request) => {
        if (request.method === "GET" && request.url === "/admin/settings") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                id: "op-1",
                name: currentOperatorName,
                slug: "campus-wifi-hub",
                supportPhone: "+2348011111111",
                logoUrl: null,
                freeTrialEnabled: true,
                freeTrialDurationMinutes: 10,
              },
            },
          };
        }
        if (request.method === "PUT" && request.url === "/admin/settings") {
          const payload = request.data as { name?: string };
          if (payload.name) {
            currentOperatorName = payload.name;
          }
          return {
            status: 200,
            data: {
              success: true,
              data: {
                id: "op-1",
                name: currentOperatorName,
                slug: "campus-wifi-hub",
                supportPhone: "+2348011111111",
                logoUrl: null,
                freeTrialEnabled: true,
                freeTrialDurationMinutes: 10,
              },
            },
          };
        }
        if (request.method === "GET" && request.url === "/auth/me") {
          return {
            status: 200,
            data: {
              success: true,
              data: { ...operatorUser, operatorName: currentOperatorName },
            },
          };
        }
        return defaultResponder(request);
      },
    });

    render(
      <MemoryRouter initialEntries={["/admin/settings"]}>
        <App runtime={runtime} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Campus WiFi Hub" })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText("MAJAL")).not.toBeInTheDocument();

    const nameInput = await screen.findByLabelText(/business name/i);
    fireEvent.change(nameInput, { target: { value: "Campus Fiber Net" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Campus Fiber Net" })
      ).toBeInTheDocument();
    });
  });
});
