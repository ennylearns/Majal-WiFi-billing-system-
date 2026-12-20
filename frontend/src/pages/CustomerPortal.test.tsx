import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import CustomerPortal from "./CustomerPortal";
import { AuthProvider } from "../hooks/useAuth";
import type {
  AdminAuthStorage,
  AdminAuthStorageRecord,
} from "../modules/admin-auth";
import type {
  HttpTransport,
  HttpTransportRequest,
  HttpTransportResponse,
} from "../modules/http";
import { createRuntime, RuntimeProvider } from "../runtime";
import type { PortalBootstrapResult } from "../modules/captive-portal";
import type { Plan, PublicRouter, TrialStatus } from "../types";

const NOW_MS = 1_700_000_000_000;

const sampleRouters: PublicRouter[] = [
  { id: "router-1", name: "Westlands Hub #02", location: "Westlands Hub #02" },
  { id: "router-2", name: "Kilimani Center", location: "Kilimani Center" },
];

const samplePlans: Plan[] = [
  {
    id: "plan-1",
    name: "1 Hour Pass",
    price: 50,
    duration: 1,
    speedLimit: "15 Mbps",
    dataLimit: "Unlimited",
    routerId: "router-1",
    router: sampleRouters[0],
    isActive: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "plan-2",
    name: "24 Hours Unlimited",
    price: 150,
    duration: 24,
    speedLimit: "25 Mbps",
    dataLimit: "Unlimited",
    routerId: "router-2",
    router: sampleRouters[1],
    isActive: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
];

function createFakeStorage(
  initial: Partial<AdminAuthStorageRecord> = {}
): AdminAuthStorage {
  let current: AdminAuthStorageRecord = {
    token: initial.token ?? null,
    userJson: initial.userJson ?? null,
    lastVerifiedRaw: initial.lastVerifiedRaw ?? null,
  };
  return {
    read: () => ({ ...current }),
    write: (next) => {
      current = {
        token: next.token,
        userJson: next.userJson,
        lastVerifiedRaw: next.lastVerifiedRaw,
      };
    },
    clear: () => {
      current = { token: null, userJson: null, lastVerifiedRaw: null };
    },
  };
}

function createPortalTransport(options?: {
  routers?: PublicRouter[];
  plans?: Plan[];
  trialStatus?: TrialStatus;
  branding?: PortalBootstrapResult["operator"];
  portalNotFound?: boolean;
  handler?: (
    request: HttpTransportRequest
  ) => HttpTransportResponse | null | undefined;
}): { transport: HttpTransport; requests: HttpTransportRequest[] } {
  const requests: HttpTransportRequest[] = [];
  const routers = options?.routers ?? sampleRouters;
  const plans = options?.plans ?? samplePlans;
  const trialStatus: TrialStatus = options?.trialStatus ?? {
    status: "ELIGIBLE",
    isEligible: true,
    inCooldown: false,
  };

  const transport: HttpTransport = async (request) => {
    requests.push(request);
    const custom = options?.handler?.(request);
    if (custom) return custom;

    if (
      request.url === "/public/portal" ||
      request.url.startsWith("/public/portal/")
    ) {
      if (options?.portalNotFound) {
        return {
          status: 404,
          data: { success: false, error: "Portal not found" },
        };
      }
      return {
        status: 200,
        data: {
          success: true,
          data: {
            operator: options?.branding ?? null,
            routers,
            plans,
          },
        },
      };
    }

    if (request.url === "/public/routers") {
      return { status: 200, data: { success: true, data: routers } };
    }

    if (request.url === "/public/plans") {
      return { status: 200, data: { success: true, data: plans } };
    }

    if (request.url.startsWith("/public/trial/status")) {
      return { status: 200, data: { success: true, data: trialStatus } };
    }

    return { status: 404, data: { error: "Not found" } };
  };

  return { transport, requests };
}

function renderWithRuntime({
  initialEntry = "/?router=router-1&mac=AA:BB:CC:DD:EE:FF",
  transport,
  storage = createFakeStorage(),
}: {
  initialEntry?: string;
  transport?: HttpTransport;
  storage?: AdminAuthStorage;
} = {}) {
  const resolved = transport ?? createPortalTransport().transport;
  const runtime = createRuntime({
    transport: resolved,
    storage,
    clock: { now: () => NOW_MS },
  });

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <RuntimeProvider runtime={runtime}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<CustomerPortal />} />
            <Route path="/portal" element={<CustomerPortal />} />
            <Route path="/p/:slug" element={<CustomerPortal />} />
            <Route path="/admin" element={<div>Admin</div>} />
          </Routes>
        </AuthProvider>
      </RuntimeProvider>
    </MemoryRouter>
  );
}

describe("CustomerPortal", () => {
  it("renders brand header, unrecognized param warning, and switches router location", async () => {
    renderWithRuntime({
      initialEntry: "/?router=unknown-hub&mac=AA:BB:CC:DD:EE:FF",
    });

    await waitFor(() => {
      expect(screen.getByText(/Unknown location/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/MAJAL/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ISP/i).length).toBeGreaterThan(0);
    expect(screen.getByText("unknown-hub")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /select location/i }));
    fireEvent.click(screen.getByRole("button", { name: /Kilimani Center/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^24 Hours Unlimited/i })
      ).toBeInTheDocument();
    });
  });

  it("only renders the Admin link when authenticated as admin", async () => {
    renderWithRuntime();
    await waitFor(() => {
      expect(screen.getByText("Westlands Hub #02")).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("link", { name: /^admin$/i })
    ).not.toBeInTheDocument();

    cleanup();

    const adminStorage = createFakeStorage({
      token: "admin-token",
      userJson: JSON.stringify({
        id: "admin-1",
        phone: "+2348000000000",
        email: "admin@majalisp.com",
        role: "ADMIN",
        isActive: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      lastVerifiedRaw: String(NOW_MS),
    });

    renderWithRuntime({ storage: adminStorage });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /^admin$/i })).toHaveAttribute(
        "href",
        "/admin"
      );
    });
  });

  it("selects a plan, opens guest contact modal when contact is missing, validates, and initiates payment", async () => {
    const { transport, requests } = createPortalTransport({
      plans: [
        samplePlans[0],
        {
          ...samplePlans[1],
          id: "plan-1b",
          name: "3 Hours Pass",
          price: 100,
          duration: 3,
          routerId: "router-1",
          router: sampleRouters[0],
        },
      ],
      handler: (request) => {
        if (request.method === "POST" && request.url === "/public/payment") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                reference: "ref_123",
                authorization_url: "https://checkout.bachs.io/mock/ref_123",
              },
            },
          };
        }
        if (request.url.startsWith("/public/payment/status/ref_123")) {
          return {
            status: 200,
            data: {
              success: true,
              data: { status: "PENDING" },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({ transport });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^1 Hour Pass/i })
      ).toBeInTheDocument();
    });

    const firstPlan = screen.getByRole("button", { name: /^1 Hour Pass/i });
    expect(firstPlan).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /^3 Hours Pass/i }));
    expect(
      screen.getByRole("button", { name: /^3 Hours Pass/i })
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /Pay.*3 Hours Pass/i }));

    expect(screen.getByTestId("identity-prompt-modal")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Continue to Payment/i })
    );
    expect(screen.getByText(/Phone number is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Phone Number/i), {
      target: { value: "0712345678" },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "guest@example.com" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Continue to Payment/i })
    );

    await waitFor(() => {
      expect(screen.getByText(/Confirming Payment/i)).toBeInTheDocument();
    });
    expect(
      requests.some((r) => r.method === "POST" && r.url === "/public/payment")
    ).toBe(true);
  });

  it("starts a free trial, shows active countdown, and handles cooldown state", async () => {
    const { transport } = createPortalTransport({
      handler: (request) => {
        if (
          request.method === "POST" &&
          request.url === "/public/trial/start"
        ) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                session: {
                  id: "sess-trial",
                  plan: "10-Minute Free Trial",
                  endTime: new Date(Date.now() + 90_000).toISOString(),
                },
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({ transport });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /try free/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /try free/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("status", { name: /trial countdown/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("trial-countdown")).toHaveTextContent(
      /^01:(29|30)$/
    );
    expect(
      screen.queryByRole("button", { name: /try free/i })
    ).not.toBeInTheDocument();

    cleanup();

    const { transport: cooldownTransport } = createPortalTransport({
      trialStatus: {
        status: "COOLDOWN",
        isEligible: false,
        inCooldown: true,
        remainingHours: 18,
        remainingMinutes: 30,
      },
    });

    renderWithRuntime({ transport: cooldownTransport });
    await waitFor(() => {
      expect(
        screen.getByText(/Next free trial in 18h 30m/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: /try free/i })
    ).not.toBeInTheDocument();
  });

  it("completes checkout return flow and handles cancelled or unconfigured payments", async () => {
    const { transport: completedTransport } = createPortalTransport({
      handler: (request) => {
        if (request.url.startsWith("/public/payment/status/chk_1")) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                status: "COMPLETED",
                sessionToken: "sess_tok_1",
                payment: { plan: samplePlans[0] },
              },
            },
          };
        }
        if (request.method === "POST" && request.url === "/public/connect") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                session: {
                  plan: "1 Hour Pass",
                  endTime: new Date(NOW_MS + 3_600_000).toISOString(),
                },
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?router=router-1&mac=AA:BB:CC:DD:EE:FF&checkout_id=chk_1",
      transport: completedTransport,
    });

    await waitFor(() => {
      expect(screen.getByText(/Internet Activated/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Start Browsing/i }));
    expect(screen.getByTestId("paid-plan-active-banner")).toBeInTheDocument();
    expect(screen.getByText(/Connected · 1 Hour Pass/i)).toBeInTheDocument();

    cleanup();

    renderWithRuntime({
      initialEntry:
        "/?router=router-1&mac=AA:BB:CC:DD:EE:FF&payment_cancelled=1",
    });
    await waitFor(() => {
      expect(screen.getByText(/Payment Cancelled/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Try Again/i }));
    expect(screen.queryByText(/Payment Cancelled/i)).not.toBeInTheDocument();

    cleanup();

    const { transport: unconfiguredTransport } = createPortalTransport({
      handler: (request) => {
        if (request.method === "POST" && request.url === "/public/payment") {
          return {
            status: 503,
            data: {
              success: false,
              error: "Online payments not yet configured",
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry:
        "/?router=router-1&mac=AA:BB:CC:DD:EE:FF&phone=0712345678&email=a@b.com",
      transport: unconfiguredTransport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Pay.*1 Hour Pass/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Pay.*1 Hour Pass/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Pay.*1 Hour Pass/i })
      ).not.toBeDisabled();
    });
    expect(
      screen.queryByText(/Redirecting to Checkout/i)
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Try free/i })
    ).not.toBeDisabled();
  });

  it("renders operator branding, handles disabled trial, portal 404, and soft-locked status", async () => {
    const { transport: brandedTransport } = createPortalTransport({
      branding: {
        id: "op-1",
        name: "Alpha WiFi",
        slug: "alpha-wifi",
        logoUrl: "https://cdn.example.com/alpha.png",
        supportPhone: "+2348011111111",
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 25,
      },
    });

    renderWithRuntime({
      initialEntry: "/p/alpha-wifi?router=router-1",
      transport: brandedTransport,
    });

    await waitFor(() => {
      expect(screen.getByText("Alpha WiFi")).toBeInTheDocument();
    });
    expect(screen.getByRole("img", { name: "Alpha WiFi" })).toHaveAttribute(
      "src",
      "https://cdn.example.com/alpha.png"
    );
    expect(screen.getByText("25-minute free trial")).toBeInTheDocument();
    expect(screen.getByText("Support: +2348011111111")).toBeInTheDocument();

    cleanup();

    const { transport: noTrialTransport } = createPortalTransport({
      branding: {
        id: "op-1",
        name: "Alpha WiFi",
        slug: "alpha-wifi",
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: false,
        freeTrialDurationMinutes: 10,
      },
    });

    renderWithRuntime({
      initialEntry: "/p/alpha-wifi",
      transport: noTrialTransport,
    });
    await waitFor(() => {
      expect(screen.getByText("Alpha WiFi")).toBeInTheDocument();
    });
    expect(screen.queryByText(/free trial/i)).not.toBeInTheDocument();

    cleanup();

    const { transport: notFoundTransport } = createPortalTransport({
      portalNotFound: true,
    });
    renderWithRuntime({
      initialEntry: "/p/missing-isp",
      transport: notFoundTransport,
    });
    await waitFor(() => {
      expect(screen.getByText("Portal not found")).toBeInTheDocument();
    });

    cleanup();

    const { transport: lockedTransport } = createPortalTransport({
      branding: {
        id: "op-1",
        name: "Locked WiFi",
        slug: "locked-wifi",
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
        subscriptionStatus: "SOFT_LOCKED",
        serviceUnavailable: true,
      },
    });

    renderWithRuntime({
      initialEntry: "/p/locked-wifi",
      transport: lockedTransport,
    });
    await waitFor(() => {
      expect(
        screen.getByText(/Service temporarily unavailable/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: /Pay/i })
    ).not.toBeInTheDocument();
  });

  it("auto-resumes paid session on load, hides plan list and Pay button, and keeps banner visible during Soft Lock", async () => {
    const endTime = new Date(NOW_MS + 3_600_000).toISOString();
    const { transport: resumedPaidTransport } = createPortalTransport({
      handler: (request) => {
        if (
          request.method === "POST" &&
          request.url === "/public/session/resume"
        ) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                active: true,
                session: {
                  id: "sess-paid-1",
                  kind: "paid",
                  planName: "1 Hour Pass",
                  startTime: new Date(NOW_MS - 60_000).toISOString(),
                  endTime,
                  routerId: "router-1",
                },
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?router=router-1&mac=AA:BB:CC:DD:EE:FF&ip=10.5.50.10",
      transport: resumedPaidTransport,
    });

    await waitFor(() => {
      expect(screen.getByTestId("paid-plan-active-banner")).toBeInTheDocument();
    });
    expect(screen.getByText(/Connected · 1 Hour Pass/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /1 Hour Pass/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Pay/i })
    ).not.toBeInTheDocument();

    cleanup();

    const { transport: softLockedPaidTransport } = createPortalTransport({
      branding: {
        id: "op-1",
        name: "Locked WiFi",
        slug: "locked-wifi",
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
        subscriptionStatus: "SOFT_LOCKED",
        serviceUnavailable: true,
      },
      handler: (request) => {
        if (
          request.method === "POST" &&
          request.url === "/public/session/resume"
        ) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                active: true,
                session: {
                  id: "sess-paid-2",
                  kind: "paid",
                  planName: "1 Hour Pass",
                  startTime: new Date(NOW_MS - 60_000).toISOString(),
                  endTime,
                  routerId: "router-1",
                },
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/p/locked-wifi?router=router-1&mac=AA:BB:CC:DD:EE:FF",
      transport: softLockedPaidTransport,
    });

    await waitFor(() => {
      expect(screen.getByTestId("paid-plan-active-banner")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Service temporarily unavailable/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Pay/i })
    ).not.toBeInTheDocument();
  });

  it("keeps plan list and Pay button visible during an active Free Trial", async () => {
    const { transport: resumedTrialTransport } = createPortalTransport({
      handler: (request) => {
        if (
          request.method === "POST" &&
          request.url === "/public/session/resume"
        ) {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                active: true,
                session: {
                  id: "sess-trial-1",
                  kind: "trial",
                  planName: "10-Minute Free Trial",
                  startTime: new Date(Date.now() - 60_000).toISOString(),
                  endTime: new Date(Date.now() + 540_000).toISOString(),
                  routerId: "router-1",
                },
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?router=router-1&mac=AA:BB:CC:DD:EE:FF",
      transport: resumedTrialTransport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("status", { name: /trial countdown/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /1 Hour Pass/i, pressed: true })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pay/i })).toBeInTheDocument();
  });

  it("hides free trial prompt and Try free button when operator is SOFT_LOCKED", async () => {
    const { transport: softLockedTransport } = createPortalTransport({
      branding: {
        id: "op-1",
        name: "Locked WiFi",
        slug: "locked-wifi",
        logoUrl: null,
        supportPhone: null,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
        subscriptionStatus: "SOFT_LOCKED",
        serviceUnavailable: true,
      },
    });

    renderWithRuntime({
      initialEntry: "/p/locked-wifi?router=router-1&mac=AA:BB:CC:DD:EE:FF",
      transport: softLockedTransport,
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Service temporarily unavailable/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: /Try free/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/free trial/i)).not.toBeInTheDocument();
  });

  it("renders Buy a plan and Use a voucher tabs, auto-selects Use a voucher with ?voucher=CODE, redeems and persists voucher code with Copy button", async () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    });
    const endTime = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const { transport } = createPortalTransport({
      handler: (req) => {
        if (req.url === "/public/vouchers/redeem" && req.method === "POST") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                sessionToken: "tok-voucher-1",
                plan: {
                  id: "plan-1",
                  name: "1 Hour Pass",
                  price: 50,
                  duration: 1,
                  dataLimit: "Unlimited",
                  speedLimit: "15 Mbps",
                },
                startTime: new Date().toISOString(),
                endTime,
                voucherCode: "A7K9",
                transferred: false,
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?routerId=router-1&mac=AA:BB:CC:DD:EE:01&voucher=a7k9",
      transport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /Use a voucher/i })
      ).toHaveAttribute("aria-selected", "true");
    });

    const input = screen.getByLabelText(/Voucher code/i) as HTMLInputElement;
    expect(input.value).toBe("A7K9");

    fireEvent.click(screen.getByRole("button", { name: /^Connect$/i }));

    await waitFor(() => {
      expect(
        screen.getByTestId("paid-plan-active-banner")
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("active-voucher-code")).toHaveTextContent("A7K9");
    expect(screen.getByRole("button", { name: /Copy/i })).toBeInTheDocument();
    expect(store.get("majal_portal_voucher_session")).toContain("A7K9");
  });

  it("switches to Use a voucher tab and shows inline error on invalid voucher code", async () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    });
    const { transport } = createPortalTransport({
      handler: (req) => {
        if (req.url === "/public/vouchers/redeem" && req.method === "POST") {
          return {
            status: 404,
            data: {
              success: false,
              code: "VOUCHER_NOT_FOUND",
              error: "Voucher code not found",
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?routerId=router-1",
      transport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /Buy a plan/i })
      ).toHaveAttribute("aria-selected", "true");
    });

    fireEvent.click(screen.getByRole("tab", { name: /Use a voucher/i }));
    fireEvent.change(screen.getByLabelText(/Voucher code/i), {
      target: { value: "ZZZZ" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Voucher code not found"
      );
    });
  });

  it("displays transfer feedback when an active voucher is moved from another device", async () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    });
    const endTime = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const { transport } = createPortalTransport({
      handler: (req) => {
        if (req.url === "/public/vouchers/redeem" && req.method === "POST") {
          return {
            status: 200,
            data: {
              success: true,
              data: {
                sessionToken: "tok-voucher-handover",
                plan: {
                  id: "plan-1",
                  name: "1 Hour Pass",
                  price: 50,
                  duration: 1,
                  dataLimit: "Unlimited",
                  speedLimit: "15 Mbps",
                },
                startTime: new Date().toISOString(),
                endTime,
                voucherCode: "HND1",
                transferred: true,
              },
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?routerId=router-1&mac=AA:BB:CC:DD:EE:20&voucher=HND1",
      transport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /Use a voucher/i })
      ).toHaveAttribute("aria-selected", "true");
    });

    fireEvent.click(screen.getByRole("button", { name: /^Connect$/i }));

    await waitFor(() => {
      expect(
        screen.getByTestId("voucher-transferred-notice")
      ).toHaveTextContent(/transferred to this device/i);
    });
    expect(screen.getByTestId("active-voucher-code")).toHaveTextContent("HND1");
  });

  it("displays descriptive inline error when voucher session was terminated", async () => {
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    });
    const { transport } = createPortalTransport({
      handler: (req) => {
        if (req.url === "/public/vouchers/redeem" && req.method === "POST") {
          return {
            status: 410,
            data: {
              success: false,
              code: "VOUCHER_SESSION_TERMINATED",
              error: "This voucher session has been terminated by the operator",
            },
          };
        }
        return null;
      },
    });

    renderWithRuntime({
      initialEntry: "/?routerId=router-1&voucher=TRM1",
      transport,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /Use a voucher/i })
      ).toHaveAttribute("aria-selected", "true");
    });

    fireEvent.click(screen.getByRole("button", { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "This voucher session has been terminated by the operator"
      );
    });
  });
});
