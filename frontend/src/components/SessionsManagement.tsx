import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useSearchParams } from "react-router-dom";
import { Power, RefreshCw, Loader2, X } from "lucide-react";
import { getErrorMessage } from "../modules/http";
import { useRuntime } from "../runtime";
import toast from "react-hot-toast";
import type { Session } from "../types";

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "ACTIVE", label: "Active" },
  { value: "EXPIRED", label: "Expired" },
  { value: "TERMINATED", label: "Terminated" },
] as const;

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

function subscriberLabel(session: Session): string {
  return session.user?.phone || session.phone || "Guest Device";
}

function formatElapsed(start: string, end?: string): string {
  const startTime = new Date(start).getTime();
  const endTime = end ? new Date(end).getTime() : Date.now();
  const diff = Math.max(0, endTime - startTime);
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  return `${hours}h ${minutes}m`;
}

function formatTimestamp(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-NG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function StatusDot({ status }: { status: Session["status"] }) {
  const dotColor =
    status === "ACTIVE"
      ? "bg-emerald-400"
      : status === "EXPIRED"
        ? "bg-amber-400"
        : "bg-red-400";
  const label =
    status === "ACTIVE"
      ? "Active"
      : status === "EXPIRED"
        ? "Expired"
        : "Terminated";
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span
        className={
          status === "ACTIVE" ? "text-admin-text" : "text-admin-text-secondary"
        }
      >
        {label}
      </span>
    </span>
  );
}

const SessionsManagement: React.FC = () => {
  const { adminEndpoints } = useRuntime();
  const [searchParams] = useSearchParams();
  const highlightedSessionId = searchParams.get("sessionId");
  const autoOpenedSessionIdRef = useRef<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);

  const fetchSessions = useCallback(async () => {
    try {
      setLoading(true);
      const res = await adminEndpoints.getSessions({
        page: currentPage,
        limit: 10,
        status: statusFilter === "all" ? undefined : statusFilter,
      });

      setSessions(res.items);
      setTotalPages(res.pagination.pages);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to load sessions"));
    } finally {
      setLoading(false);
    }
  }, [adminEndpoints, currentPage, statusFilter]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  useEffect(() => {
    if (!highlightedSessionId) {
      autoOpenedSessionIdRef.current = null;
      return;
    }
    if (autoOpenedSessionIdRef.current === highlightedSessionId) {
      return;
    }
    if (loading) {
      return;
    }
    const matched = sessions.find((s) => s.id === highlightedSessionId);
    if (matched) {
      autoOpenedSessionIdRef.current = highlightedSessionId;
      setSelectedSession(matched);
      return;
    }

    let cancelled = false;
    autoOpenedSessionIdRef.current = highlightedSessionId;
    void adminEndpoints
      .getSessionById(highlightedSessionId)
      .then((fetched) => {
        if (!cancelled) {
          setSelectedSession(fetched);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(getErrorMessage(error, "Failed to load session details"));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [adminEndpoints, highlightedSessionId, loading, sessions]);

  const handleStatusFilterChange = (status: string) => {
    setStatusFilter(status);
    setCurrentPage(1);
    setSelectedSession(null);
  };

  const handleTerminateSession = async (sessionId: string) => {
    if (!confirm("Are you sure you want to disconnect this session?")) return;
    try {
      await adminEndpoints.terminateSession(sessionId);
      toast.success("Session disconnected");
      if (selectedSession?.id === sessionId) setSelectedSession(null);
      fetchSessions();
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Failed to disconnect session"));
    }
  };

  const stats = useMemo(() => {
    const activeCount = sessions.filter((s) => s.status === "ACTIVE").length;
    return { activeCount, totalCount: sessions.length };
  }, [sessions]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
            Sessions
          </h1>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Monitor connected devices and active WiFi access.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchSessions}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {loading ? (
        <div
          className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center gap-3 text-admin-text-muted`}
        >
          <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
          <span className="text-xs font-mono uppercase tracking-[0.05em]">
            Loading sessions…
          </span>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="text-xs font-medium text-admin-text-muted">
                Connected Now
              </div>
              <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
                {stats.activeCount}
              </div>
              <div className="text-xs text-admin-text-muted mt-2">
                Devices currently online
              </div>
            </div>

            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="text-xs font-medium text-admin-text-muted">
                Total Sessions
              </div>
              <div className="font-display text-[28px] font-semibold text-admin-text tabular-nums tracking-[-0.02em] mt-2 leading-none">
                {stats.totalCount}
              </div>
              <div className="text-xs text-admin-text-muted mt-2">
                Active, expired, and disconnected
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 border-b border-admin-border overflow-x-auto">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => handleStatusFilterChange(tab.value)}
                className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                  statusFilter === tab.value
                    ? "border-admin-accent text-admin-text"
                    : "border-transparent text-admin-text-muted hover:text-admin-text"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {sessions.length === 0 ? (
            <div
              className={`${ELEVATED_CARD} p-12 text-center text-[13px] text-admin-text-muted`}
            >
              No sessions found for this status filter.
            </div>
          ) : (
            <div
              className={`${ELEVATED_CARD} divide-y divide-admin-border/70 overflow-hidden`}
            >
              {sessions.map((session) => (
                <div
                  key={session.id}
                  data-highlighted={
                    session.id === highlightedSessionId ? "true" : undefined
                  }
                  className={`p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-admin-control/40 transition-colors ${
                    session.id === highlightedSessionId
                      ? "bg-admin-accent-bg/30 border-l-2 border-admin-accent"
                      : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[14px] font-medium text-admin-text">
                        {subscriberLabel(session)}
                      </span>
                      <StatusDot status={session.status} />
                      <span className="text-xs text-admin-text-muted">
                        ·{" "}
                        {session.plan?.name ||
                          (session.isTrial ? "Free Trial" : "—")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-admin-text-secondary">
                      <span className="font-mono">
                        {session.ipAddress || "—"}
                      </span>
                      {session.macAddress && (
                        <span className="font-mono text-admin-text-muted">
                          {session.macAddress}
                        </span>
                      )}
                      <span>
                        {formatElapsed(session.startTime, session.endTime)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-admin-border/60">
                    <button
                      type="button"
                      onClick={() => setSelectedSession(session)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
                    >
                      Details
                    </button>
                    {session.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => handleTerminateSession(session.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs font-medium text-admin-danger hover:border-admin-danger/60 transition-colors"
                      >
                        <Power className="w-3 h-3" />
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-admin-text-muted pt-1">
              <span className="font-mono tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage(Math.min(totalPages, currentPage + 1))
                  }
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium hover:border-admin-border-strong disabled:opacity-40 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedSession && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setSelectedSession(null)}
          />
          <div className="relative z-10 w-full max-w-[420px] bg-admin-surface border-l border-admin-border h-full flex flex-col">
            <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  Session Details
                </div>
                <h2 className="font-display text-base font-semibold text-admin-text mt-0.5">
                  {subscriberLabel(selectedSession)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                aria-label="Close drawer"
                className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-6">
              <div className="divide-y divide-admin-border/70 border-y border-admin-border/70 text-xs">
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Status</span>
                  <StatusDot status={selectedSession.status} />
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Plan</span>
                  <span className="text-admin-text font-medium">
                    {selectedSession.plan?.name ||
                      (selectedSession.isTrial ? "Free Trial" : "—")}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">IP Address</span>
                  <span className="font-mono text-admin-text">
                    {selectedSession.ipAddress || "—"}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">MAC Address</span>
                  <span className="font-mono text-admin-text">
                    {selectedSession.macAddress || "—"}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Started</span>
                  <span className="font-mono text-admin-text-secondary">
                    {formatTimestamp(selectedSession.startTime)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between">
                  <span className="text-admin-text-muted">Ended</span>
                  <span className="font-mono text-admin-text-secondary">
                    {formatTimestamp(selectedSession.endTime)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-admin-text-muted shrink-0">
                    Session Token
                  </span>
                  <span className="font-mono text-admin-text-secondary truncate">
                    {selectedSession.sessionToken}
                  </span>
                </div>
              </div>

              {selectedSession.status === "ACTIVE" && (
                <button
                  type="button"
                  onClick={() => handleTerminateSession(selectedSession.id)}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs font-medium text-admin-danger hover:border-admin-danger/60 transition-colors"
                >
                  <Power className="w-3.5 h-3.5" />
                  Disconnect Session
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SessionsManagement;
