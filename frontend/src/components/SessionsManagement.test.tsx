import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import toast from "react-hot-toast";
import SessionsManagement from "./SessionsManagement";
import type { HttpTransport, HttpTransportRequest } from "../modules/http";
import { createRuntime, RuntimeProvider } from "../runtime";

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockSessions = [
  {
    id: "sess-1",
    userId: "user-1",
    planId: "plan-1",
    sessionToken: "tok-1",
    ipAddress: "10.250.0.10",
    macAddress: "AA:BB:CC:DD:EE:FF",
    status: "ACTIVE" as const,
    startTime: "2026-03-01T10:00:00Z",
    user: {
      id: "user-1",
      phone: "+2348000000001",
      role: "CUSTOMER" as const,
      isActive: true,
      createdAt: "2026-01-01",
    },
    plan: {
      id: "plan-1",
      name: "Daily 24h Plan",
      price: 100,
      duration: 24,
      dataLimit: "5GB",
      speedLimit: "10Mbps",
      isActive: true,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  },
];

function renderWithRuntime(
  transport?: HttpTransport,
  initialEntry = "/admin/sessions"
) {
  const defaultTransport: HttpTransport = async () => ({
    status: 200,
    data: {
      success: true,
      data: {
        sessions: mockSessions,
        pagination: { page: 1, limit: 10, total: 1, pages: 1 },
      },
    },
  });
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
      <MemoryRouter initialEntries={[initialEntry]}>
        <SessionsManagement />
      </MemoryRouter>
    </RuntimeProvider>
  );
}

describe("SessionsManagement Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders sessions from unwrapped PaginatedList and disconnects active session", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const requests: HttpTransportRequest[] = [];
    renderWithRuntime(async (req) => {
      requests.push(req);
      if (
        req.method === "POST" &&
        req.url === "/admin/sessions/sess-1/terminate"
      ) {
        return {
          status: 200,
          data: { success: true, message: "Session terminated successfully" },
        };
      }
      return {
        status: 200,
        data: {
          success: true,
          data: {
            sessions: mockSessions,
            pagination: { page: 1, limit: 10, total: 1, pages: 1 },
          },
        },
      };
    });

    await waitFor(() =>
      expect(screen.getByText("+2348000000001")).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));

    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "POST",
          url: "/admin/sessions/sess-1/terminate",
        })
      );
    });
    expect(toast.success).toHaveBeenCalledWith("Session disconnected");
    confirmSpy.mockRestore();
  });

  it("surfaces HttpError.message in error toast when loading sessions fails", async () => {
    renderWithRuntime(async () => ({
      status: 500,
      data: { success: false, error: "Sessions query timed out" },
    }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Sessions query timed out");
    });
  });

  it("surfaces HttpError.message in error toast when disconnecting a session fails", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithRuntime(async ({ method }) =>
      method === "POST"
        ? {
            status: 502,
            data: { success: false, error: "MikroTik router unreachable" },
          }
        : {
            status: 200,
            data: {
              success: true,
              data: {
                sessions: mockSessions,
                pagination: { page: 1, limit: 10, total: 1, pages: 1 },
              },
            },
          }
    );

    await waitFor(() =>
      expect(screen.getByText("+2348000000001")).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("MikroTik router unreachable");
    });
    confirmSpy.mockRestore();
  });

  it("auto-opens session details drawer and highlights row when sessionId query param is present", async () => {
    renderWithRuntime(undefined, "/admin/sessions?sessionId=sess-1");

    await waitFor(() => {
      expect(screen.getByText("Session Details")).toBeInTheDocument();
    });
    expect(screen.getByText("tok-1")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /disconnect session/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /close drawer/i }));
    await waitFor(() => {
      expect(screen.queryByText("Session Details")).not.toBeInTheDocument();
    });
  });

  it("fetches and opens session details drawer when sessionId query param is not on page 1", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const requests: HttpTransportRequest[] = [];
    const page2Session = {
      ...mockSessions[0],
      id: "sess-page-2",
      sessionToken: "tok-page-2",
      user: { ...mockSessions[0].user, phone: "+2348000000099" },
    };

    renderWithRuntime(async (req) => {
      requests.push(req);
      if (req.method === "GET" && req.url === "/admin/sessions/sess-page-2") {
        return { status: 200, data: { success: true, data: page2Session } };
      }
      if (
        req.method === "POST" &&
        req.url === "/admin/sessions/sess-page-2/terminate"
      ) {
        return {
          status: 200,
          data: { success: true, message: "Session terminated successfully" },
        };
      }
      return {
        status: 200,
        data: {
          success: true,
          data: {
            sessions: mockSessions,
            pagination: { page: 1, limit: 10, total: 15, pages: 2 },
          },
        },
      };
    }, "/admin/sessions?sessionId=sess-page-2");

    await waitFor(() => {
      expect(screen.getByText("Session Details")).toBeInTheDocument();
      expect(screen.getByText("tok-page-2")).toBeInTheDocument();
    });
    expect(requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        url: "/admin/sessions/sess-page-2",
      })
    );

    fireEvent.click(
      screen.getByRole("button", { name: /disconnect session/i })
    );
    await waitFor(() => {
      expect(requests).toContainEqual(
        expect.objectContaining({
          method: "POST",
          url: "/admin/sessions/sess-page-2/terminate",
        })
      );
    });
    expect(toast.success).toHaveBeenCalledWith("Session disconnected");
    confirmSpy.mockRestore();
  });
});
