import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import toast from "react-hot-toast";
import VouchersManagement from "./VouchersManagement";
import type { HttpTransport, HttpTransportRequest } from "../modules/http";
import { createRuntime, RuntimeProvider } from "../runtime";

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockRouters = [
  {
    id: "router-1",
    name: "Lobby Router",
    location: "Ground Floor",
    host: "10.250.0.2",
    port: 8728,
    username: "admin",
    isActive: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "router-2",
    name: "Rooftop Router",
    location: "Floor 3",
    host: "10.250.0.3",
    port: 8728,
    username: "admin",
    isActive: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

const mockPlans = [
  {
    id: "plan-scoped",
    name: "24h Pass",
    price: 500,
    duration: 24,
    dataLimit: "Unlimited",
    speedLimit: "10Mbps",
    isActive: true,
    routerId: "router-1",
    router: { id: "router-1", name: "Lobby Router", location: "Ground Floor" },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "plan-global",
    name: "Global Weekly",
    price: 2000,
    duration: 168,
    dataLimit: "Unlimited",
    speedLimit: "15Mbps",
    isActive: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

const initialVouchers = [
  {
    id: "v-1",
    operatorId: "op-1",
    batchId: "batch-1",
    planId: "plan-scoped",
    routerId: "router-1",
    code: "AB23",
    status: "UNUSED",
    effectiveStatus: "UNUSED",
    expiresAt: null,
    redeemedAt: null,
    sessionId: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    plan: {
      id: "plan-scoped",
      name: "24h Pass",
      price: 500,
      duration: 24,
      dataLimit: "Unlimited",
      speedLimit: "10Mbps",
    },
    router: { id: "router-1", name: "Lobby Router", location: "Ground Floor" },
  },
  {
    id: "v-2",
    operatorId: "op-1",
    batchId: "batch-1",
    planId: "plan-scoped",
    routerId: "router-1",
    code: "CD45",
    status: "UNUSED",
    effectiveStatus: "EXPIRED",
    expiresAt: "2026-12-19T10:00:00.000Z",
    redeemedAt: null,
    sessionId: null,
    createdAt: "2026-12-18T10:00:00.000Z",
    plan: {
      id: "plan-scoped",
      name: "24h Pass",
      price: 500,
      duration: 24,
      dataLimit: "Unlimited",
      speedLimit: "10Mbps",
    },
    router: { id: "router-1", name: "Lobby Router", location: "Ground Floor" },
  },
];

const initialBatches = [
  {
    id: "batch-1",
    operatorId: "op-1",
    planId: "plan-scoped",
    routerId: "router-1",
    quantity: 2,
    expiresAt: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    plan: {
      id: "plan-scoped",
      name: "24h Pass",
      price: 500,
      duration: 24,
      dataLimit: "Unlimited",
      speedLimit: "10Mbps",
    },
    router: { id: "router-1", name: "Lobby Router", location: "Ground Floor" },
    totalCount: 2,
    unusedCount: 1,
    redeemedCount: 0,
    expiredCount: 1,
  },
];

const initialSummary = {
  totalGenerated: 3,
  totalBatches: 1,
  unusedCount: 1,
  unusedValue: 500,
  redeemedCount: 1,
  redeemedPercentage: 33.3,
  soldValue: 2000,
};

const initialStockByPlan = [
  {
    planId: "plan-scoped",
    planName: "24h Pass",
    planPrice: 500,
    total: 2,
    unused: 1,
    redeemed: 0,
    expired: 1,
  },
  {
    planId: "plan-global",
    planName: "Global Weekly",
    planPrice: 2000,
    total: 1,
    unused: 0,
    redeemed: 1,
    expired: 0,
  },
];

function renderVouchers(transport?: HttpTransport) {
  const defaultTransport: HttpTransport = async (req) => {
    if (req.url === "/admin/vouchers") {
      return {
        status: 200,
        data: {
          success: true,
          data: {
            vouchers: initialVouchers,
            summary: initialSummary,
            stockByPlan: initialStockByPlan,
            pagination: { page: 1, limit: 50, total: 2, pages: 1 },
          },
        },
      };
    }
    if (req.url === "/admin/vouchers/batches" && req.method === "GET") {
      return { status: 200, data: { success: true, data: initialBatches } };
    }
    if (req.url === "/admin/plans") {
      return { status: 200, data: { success: true, data: mockPlans } };
    }
    if (req.url === "/admin/routers") {
      return { status: 200, data: { success: true, data: mockRouters } };
    }
    if (req.url === "/admin/onboarding") {
      return {
        status: 200,
        data: {
          success: true,
          data: {
            gatewayConfigured: true,
            routerProvisioned: true,
            planCreated: true,
            completed: true,
            operatorSlug: "campus-wifi",
          },
        },
      };
    }
    return { status: 404, data: { success: false, error: "Not found" } };
  };

  const runtime = createRuntime({
    transport: transport ?? defaultTransport,
    storage: {
      read: () => ({
        token: "test-token",
        userJson: null,
        lastVerifiedRaw: null,
      }),
      write: () => {},
      clear: () => {},
    },
    clock: { now: () => 1_700_000_000_000 },
  });

  return render(
    <RuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <VouchersManagement />
      </MemoryRouter>
    </RuntimeProvider>
  );
}

describe("VouchersManagement Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads and displays vouchers in All codes tab and batches in Batches tab", async () => {
    renderVouchers();

    await waitFor(() => {
      expect(screen.getByText("AB23")).toBeInTheDocument();
      expect(screen.getByText("CD45")).toBeInTheDocument();
    });
    expect(screen.getAllByText("Unused").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Expired").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /batches/i }));
    await waitFor(() => {
      expect(screen.getByText(/2 codes/i)).toBeInTheDocument();
      expect(screen.getAllByText(/1 ready/i).length).toBeGreaterThan(0);
    });
  });

  it("completes 2-step Generate vouchers wizard, sends payload, and renders post-generation banner", async () => {
    const requests: HttpTransportRequest[] = [];
    let currentVouchers = [...initialVouchers];
    let currentBatches = [...initialBatches];

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderVouchers(async (req) => {
      requests.push(req);
      if (req.method === "POST" && req.url === "/admin/vouchers/batches") {
        const createdVouchers = [
          {
            id: "v-3",
            operatorId: "op-1",
            batchId: "batch-2",
            planId: "plan-global",
            routerId: "router-2",
            code: "EF67",
            status: "UNUSED",
            effectiveStatus: "UNUSED",
            expiresAt: null,
            redeemedAt: null,
            sessionId: null,
            createdAt: "2026-12-20T12:00:00.000Z",
            plan: {
              id: "plan-global",
              name: "Global Weekly",
              price: 2000,
              duration: 168,
              dataLimit: "Unlimited",
              speedLimit: "15Mbps",
            },
            router: {
              id: "router-2",
              name: "Rooftop Router",
              location: "Floor 3",
            },
          },
          {
            id: "v-4",
            operatorId: "op-1",
            batchId: "batch-2",
            planId: "plan-global",
            routerId: "router-2",
            code: "GH89",
            status: "UNUSED",
            effectiveStatus: "UNUSED",
            expiresAt: null,
            redeemedAt: null,
            sessionId: null,
            createdAt: "2026-12-20T12:00:00.000Z",
            plan: {
              id: "plan-global",
              name: "Global Weekly",
              price: 2000,
              duration: 168,
              dataLimit: "Unlimited",
              speedLimit: "15Mbps",
            },
            router: {
              id: "router-2",
              name: "Rooftop Router",
              location: "Floor 3",
            },
          },
        ];
        const createdBatch = {
          id: "batch-2",
          operatorId: "op-1",
          planId: "plan-global",
          routerId: "router-2",
          quantity: 2,
          expiresAt: null,
          createdAt: "2026-12-20T12:00:00.000Z",
          plan: createdVouchers[0].plan,
          router: createdVouchers[0].router,
        };
        currentVouchers = [...createdVouchers, ...currentVouchers];
        currentBatches = [
          {
            ...createdBatch,
            totalCount: 2,
            unusedCount: 2,
            redeemedCount: 0,
            expiredCount: 0,
          },
          ...currentBatches,
        ];
        return {
          status: 201,
          data: {
            success: true,
            data: { batch: createdBatch, vouchers: createdVouchers },
          },
        };
      }
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: currentVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: {
                page: 1,
                limit: 50,
                total: currentVouchers.length,
                pages: 1,
              },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: currentBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /generate vouchers/i }));

    const planSelect = await screen.findByLabelText(/^plan$/i);
    fireEvent.change(planSelect, { target: { value: "plan-global" } });

    const routerSelect = await screen.findByLabelText(/^router$/i);
    fireEvent.change(routerSelect, { target: { value: "router-2" } });

    fireEvent.click(screen.getByRole("button", { name: /next/i }));

    const quantityInput = await screen.findByLabelText(/^quantity$/i);
    expect(
      requests.filter(
        (r) => r.method === "POST" && r.url === "/admin/vouchers/batches"
      )
    ).toHaveLength(0);
    fireEvent.change(quantityInput, { target: { value: "2" } });

    fireEvent.click(
      screen.getByRole("button", { name: /generate 2 vouchers/i })
    );

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "POST",
          url: "/admin/vouchers/batches",
          data: {
            planId: "plan-global",
            routerId: "router-2",
            quantity: 2,
            expiresAt: null,
          },
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /Generated 2 vouchers for Global Weekly/i
      );
      expect(screen.getByText("EF67")).toBeInTheDocument();
      expect(screen.getByText("GH89")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /copy as message/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /print now/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /copy as message/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain("EF67");
      expect(writeText.mock.calls[0][0]).toContain("GH89");
      expect(toast.success).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: /print now/i }));
    const printDialog = await screen.findByRole("dialog");
    expect(printDialog).toHaveTextContent("Print Studio");
    expect(printDialog).toHaveTextContent("EF67");
    expect(printDialog).toHaveTextContent("GH89");
  });

  it("auto-inherits router when selecting a router-scoped plan in the wizard", async () => {
    renderVouchers();

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /generate vouchers/i }));

    const planSelect = (await screen.findByLabelText(
      /^plan$/i
    )) as HTMLSelectElement;
    expect(planSelect.value).toBe("plan-scoped");
    expect(screen.queryByLabelText(/^router$/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Lobby Router — Ground Floor/i)
    ).toBeInTheDocument();
  });

  it("displays 4 KPI cards and clickable Stock by plan bars that filter All codes", async () => {
    const requests: HttpTransportRequest[] = [];
    renderVouchers(async (req) => {
      requests.push(req);
      if (req.url === "/admin/vouchers") {
        const filtered =
          req.params?.planId === "plan-global" ? [] : initialVouchers;
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: filtered,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: {
                page: 1,
                limit: 50,
                total: filtered.length,
                pages: 1,
              },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    expect(screen.getByText("Generated")).toBeInTheDocument();
    expect(screen.getByText("Ready to sell")).toBeInTheDocument();
    expect(screen.getByText("Redeemed")).toBeInTheDocument();
    expect(screen.getByText("Sold through vouchers")).toBeInTheDocument();
    expect(screen.getAllByText("₦500").length).toBeGreaterThan(0);
    expect(screen.getByText("33.3%")).toBeInTheDocument();
    expect(screen.getAllByText("₦2,000").length).toBeGreaterThan(0);
    expect(screen.getByText("Stock by plan")).toBeInTheDocument();

    const stockButton = screen.getByRole("button", {
      name: /Global Weekly/i,
    });
    fireEvent.click(stockButton);

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "GET",
          url: "/admin/vouchers",
          params: expect.objectContaining({ planId: "plan-global" }),
        })
      );
    });
  });

  it("filters by status pills, plan select, sort dropdown, search input, and batch View codes", async () => {
    const requests: HttpTransportRequest[] = [];
    renderVouchers(async (req) => {
      requests.push(req);
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: initialVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: { page: 1, limit: 50, total: 2, pages: 1 },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /^Used$/i }));
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          url: "/admin/vouchers",
          params: expect.objectContaining({ status: "USED" }),
        })
      );
    });

    fireEvent.change(screen.getByLabelText(/sort vouchers/i), {
      target: { value: "code_asc" },
    });
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          url: "/admin/vouchers",
          params: expect.objectContaining({ sort: "code_asc" }),
        })
      );
    });

    fireEvent.change(screen.getByPlaceholderText(/search code/i), {
      target: { value: "ab2" },
    });
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          url: "/admin/vouchers",
          params: expect.objectContaining({ search: "ab2" }),
        })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /batches/i }));
    fireEvent.click(await screen.findByRole("button", { name: /view codes/i }));
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          url: "/admin/vouchers",
          params: expect.objectContaining({ batchId: "batch-1" }),
        })
      );
      expect(screen.getByLabelText(/clear batch filter/i)).toBeInTheDocument();
    });
  });

  it("supports click-to-copy, per-row copy as message, bulk selection actions, and hides Delete on REDEEMED rows", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const mixedVouchers = [
      ...initialVouchers,
      {
        id: "v-redeemed",
        operatorId: "op-1",
        batchId: "batch-1",
        planId: "plan-scoped",
        routerId: "router-1",
        code: "RE99",
        status: "REDEEMED",
        effectiveStatus: "REDEEMED",
        expiresAt: null,
        redeemedAt: "2026-12-20T11:00:00.000Z",
        sessionId: "sess-1",
        createdAt: "2026-12-20T09:00:00.000Z",
        plan: initialVouchers[0].plan,
        router: initialVouchers[0].router,
      },
    ];

    renderVouchers(async (req) => {
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: mixedVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: { page: 1, limit: 50, total: 3, pages: 1 },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("RE99")).toBeInTheDocument());

    expect(
      screen.getByRole("button", { name: /delete voucher AB23/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /delete voucher RE99/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^AB23$/ }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("AB23");
    });

    fireEvent.click(
      screen.getByRole("button", { name: /copy AB23 as message/i })
    );
    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith(
        expect.stringContaining("AB23")
      );
      expect(writeText).toHaveBeenLastCalledWith(
        expect.stringContaining("24h Pass")
      );
    });

    fireEvent.click(screen.getByLabelText(/select voucher AB23/i));
    fireEvent.click(screen.getByLabelText(/select voucher CD45/i));

    expect(screen.getByText(/2 selected/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /copy codes/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith("AB23\nCD45");
    });

    fireEvent.click(screen.getByRole("button", { name: /^clear$/i }));
    expect(screen.queryByText(/2 selected/i)).not.toBeInTheDocument();
  });

  it("requires confirmation before single delete, bulk delete, and batch delete unused", async () => {
    const requests: HttpTransportRequest[] = [];
    let currentVouchers = [...initialVouchers];
    let currentBatches = [...initialBatches];

    renderVouchers(async (req) => {
      requests.push(req);
      if (req.method === "DELETE" && req.url === "/admin/vouchers/v-1") {
        currentVouchers = currentVouchers.filter((v) => v.id !== "v-1");
        return {
          status: 200,
          data: {
            success: true,
            data: { deletedCount: 1, deletedBatchIds: [] },
          },
        };
      }
      if (req.method === "POST" && req.url === "/admin/vouchers/bulk-delete") {
        const ids = (req.data as { ids: string[] }).ids;
        currentVouchers = currentVouchers.filter((v) => !ids.includes(v.id));
        return {
          status: 200,
          data: {
            success: true,
            data: { deletedCount: ids.length, deletedBatchIds: [] },
          },
        };
      }
      if (
        req.method === "DELETE" &&
        req.url === "/admin/vouchers/batches/batch-1/unused"
      ) {
        currentVouchers = [];
        currentBatches = [];
        return {
          status: 200,
          data: {
            success: true,
            data: { deletedCount: 2, remainingCount: 0, batchDeleted: true },
          },
        };
      }
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: currentVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: {
                page: 1,
                limit: 50,
                total: currentVouchers.length,
                pages: 1,
              },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: currentBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(
      screen.getByRole("button", { name: /delete voucher AB23/i })
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      requests.some(
        (r) => r.method === "DELETE" && r.url === "/admin/vouchers/v-1"
      )
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /^confirm delete$/i }));
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "DELETE",
          url: "/admin/vouchers/v-1",
        })
      );
    });

    await waitFor(() =>
      expect(screen.queryByText("AB23")).not.toBeInTheDocument()
    );

    fireEvent.click(screen.getByLabelText(/select voucher CD45/i));
    fireEvent.click(screen.getByRole("button", { name: /delete unused/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^confirm delete$/i }));

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "POST",
          url: "/admin/vouchers/bulk-delete",
          data: { ids: ["v-2"] },
        })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /batches/i }));
    fireEvent.click(
      await screen.findByRole("button", { name: /delete unused/i })
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^confirm delete$/i }));

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "DELETE",
          url: "/admin/vouchers/batches/batch-1/unused",
        })
      );
    });
  });

  it("opens Single QR modal for unused voucher and omits QR action on expired voucher", async () => {
    renderVouchers();

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    expect(
      screen.queryByRole("button", { name: /show qr for cd45/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /show qr for ab23/i }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("AB23");
    expect(dialog).toHaveTextContent(
      "/p/campus-wifi?routerId=router-1&voucher=AB23"
    );
    expect(
      screen.getByTestId("voucher-qr-svg").querySelector("svg")
    ).not.toBeNull();
  });

  it("opens Print Studio from Batches Print unused, bulk selection Print, and post-generation Print now", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    const requests: HttpTransportRequest[] = [];

    renderVouchers(async (req) => {
      requests.push(req);
      if (req.url === "/admin/vouchers") {
        const onlyUnused = req.params?.status === "UNUSED";
        const list = onlyUnused
          ? initialVouchers.filter((v) => v.effectiveStatus === "UNUSED")
          : initialVouchers;
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: list,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: { page: 1, limit: 50, total: list.length, pages: 1 },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches" && req.method === "GET") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      if (req.url === "/admin/onboarding") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              gatewayConfigured: true,
              routerProvisioned: true,
              planCreated: true,
              completed: true,
              operatorSlug: "campus-wifi",
            },
          },
        };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText(/select voucher ab23/i));
    fireEvent.click(screen.getByRole("button", { name: /^print$/i }));

    const bulkDialog = await screen.findByRole("dialog");
    expect(bulkDialog).toHaveTextContent("Print Studio");
    expect(bulkDialog).toHaveTextContent("AB23");
    fireEvent.click(
      screen.getByRole("button", { name: /close print studio/i })
    );

    fireEvent.click(screen.getByRole("button", { name: /batches/i }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /print unused/i })
      ).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: /print unused/i }));

    const batchDialog = await screen.findByRole("dialog");
    expect(batchDialog).toHaveTextContent("Print Studio");
    expect(batchDialog).toHaveTextContent("AB23");
    expect(batchDialog).not.toHaveTextContent("CD45");

    fireEvent.click(screen.getByRole("button", { name: /^print$/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });

  it("renders a View session link for REDEEMED vouchers with a sessionId", async () => {
    const vouchersWithRedeemed = [
      ...initialVouchers,
      {
        id: "v-redeemed",
        operatorId: "op-1",
        batchId: "batch-1",
        planId: "plan-scoped",
        routerId: "router-1",
        code: "RM89",
        status: "REDEEMED",
        effectiveStatus: "REDEEMED",
        expiresAt: null,
        redeemedAt: "2026-12-20T11:00:00.000Z",
        sessionId: "sess-voucher-42",
        createdAt: "2026-12-20T10:00:00.000Z",
        plan: {
          id: "plan-scoped",
          name: "24h Pass",
          price: 500,
          duration: 24,
          dataLimit: "Unlimited",
          speedLimit: "10Mbps",
        },
        router: {
          id: "router-1",
          name: "Lobby Router",
          location: "Ground Floor",
        },
      },
    ];

    renderVouchers(async (req) => {
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: vouchersWithRedeemed,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: { page: 1, limit: 50, total: 3, pages: 1 },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches" && req.method === "GET") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      if (req.url === "/admin/onboarding") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              gatewayConfigured: true,
              routerProvisioned: true,
              planCreated: true,
              completed: true,
              operatorSlug: "campus-wifi",
            },
          },
        };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("RM89")).toBeInTheDocument());

    const viewSessionLink = screen.getByRole("link", {
      name: /view session for rm89/i,
    });
    expect(viewSessionLink).toHaveAttribute(
      "href",
      "/admin/sessions?sessionId=sess-voucher-42"
    );
    expect(
      screen.queryByRole("link", { name: /view session for ab23/i })
    ).not.toBeInTheDocument();
  });

  it("renders pagination controls for multi-page voucher lists and resets to page 1 when filters change", async () => {
    const requests: HttpTransportRequest[] = [];
    const page2Voucher = {
      ...initialVouchers[0],
      id: "v-page-2",
      code: "PG22",
    };

    renderVouchers(async (req) => {
      requests.push(req);
      if (req.url === "/admin/vouchers") {
        const requestedPage = Number(req.params?.page ?? 1);
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: requestedPage === 2 ? [page2Voucher] : initialVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: {
                page: requestedPage,
                limit: 50,
                total: 75,
                pages: 2,
              },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches" && req.method === "GET") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());
    expect(screen.getByText(/Page 1 of 2 · 75 total/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^previous$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^next$/i })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));

    await waitFor(() => {
      expect(screen.getByText("PG22")).toBeInTheDocument();
      expect(screen.getByText(/Page 2 of 2 · 75 total/i)).toBeInTheDocument();
    });
    expect(requests).toContainEqual(
      expect.objectContaining({
        url: "/admin/vouchers",
        params: expect.objectContaining({ page: 2 }),
      })
    );

    fireEvent.click(screen.getByRole("button", { name: /^Used$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Page 1 of 2 · 75 total/i)).toBeInTheDocument();
    });
    const lastVoucherReq = [...requests]
      .reverse()
      .find((r) => r.url === "/admin/vouchers");
    expect(lastVoucherReq?.params?.status).toBe("USED");
    expect(lastVoucherReq?.params?.page).toBeUndefined();
  });

  it("does not prematurely submit when clicking Next or submitting Step 1, and posts custom quantity on Step 2", async () => {
    const requests: HttpTransportRequest[] = [];

    renderVouchers(async (req) => {
      requests.push(req);
      if (req.method === "POST" && req.url === "/admin/vouchers/batches") {
        return {
          status: 201,
          data: {
            success: true,
            data: {
              batch: {
                id: "batch-3",
                operatorId: "op-1",
                planId: "plan-global",
                routerId: "router-2",
                quantity: 3,
                expiresAt: null,
                createdAt: "2026-12-20T12:00:00.000Z",
                plan: {
                  id: "plan-global",
                  name: "Global Weekly",
                  price: 2000,
                  duration: 168,
                },
                router: {
                  id: "router-2",
                  name: "Rooftop Router",
                  location: "Floor 3",
                },
              },
              vouchers: [],
            },
          },
        };
      }
      if (req.url === "/admin/vouchers") {
        return {
          status: 200,
          data: {
            success: true,
            data: {
              vouchers: initialVouchers,
              summary: initialSummary,
              stockByPlan: initialStockByPlan,
              pagination: { page: 1, limit: 50, total: 2, pages: 1 },
            },
          },
        };
      }
      if (req.url === "/admin/vouchers/batches") {
        return { status: 200, data: { success: true, data: initialBatches } };
      }
      if (req.url === "/admin/plans") {
        return { status: 200, data: { success: true, data: mockPlans } };
      }
      if (req.url === "/admin/routers") {
        return { status: 200, data: { success: true, data: mockRouters } };
      }
      return { status: 404, data: { success: false, error: "Not found" } };
    });

    await waitFor(() => expect(screen.getByText("AB23")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /generate vouchers/i }));
    const planSelect = await screen.findByLabelText(/^plan$/i);
    fireEvent.change(planSelect, { target: { value: "plan-global" } });

    const nextButton = screen.getByRole("button", { name: /^next$/i });
    const form = nextButton.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    const quantityInput = await screen.findByLabelText(/^quantity$/i);
    expect(
      requests.filter(
        (r) => r.method === "POST" && r.url === "/admin/vouchers/batches"
      )
    ).toHaveLength(0);

    fireEvent.change(quantityInput, { target: { value: "3" } });
    fireEvent.click(
      screen.getByRole("button", { name: /generate 3 vouchers/i })
    );

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "POST",
          url: "/admin/vouchers/batches",
          data: expect.objectContaining({ quantity: 3 }),
        })
      );
    });
  });
});
