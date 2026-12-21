import React, { useState, useEffect, useCallback } from "react";
import {
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  Building2,
  LayoutGrid,
  Users,
  Tag,
  Ticket,
  Radio,
  CreditCard,
  Router as RouterIcon,
  Settings,
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { getErrorMessage, isHttpError } from "../modules/http";
import { useRuntime } from "../runtime";
import toast from "react-hot-toast";
import type { DashboardStats, OnboardingStatus } from "../types";

import DashboardOverview from "../components/DashboardOverview";
import OnboardingChecklist from "../components/OnboardingChecklist";
import UsersManagement from "../components/UsersManagement";
import PlansManagement from "../components/PlansManagement";
import VouchersManagement from "../components/VouchersManagement";
import SessionsManagement from "../components/SessionsManagement";
import PaymentsManagement from "../components/PaymentsManagement";
import SettingsPage from "../components/SettingsPage";
import RoutersManagement from "../components/RoutersManagement";
import PlatformOperatorsManagement from "../components/PlatformOperatorsManagement";
import { MajalLogo } from "../components/MajalLogo";

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { name: "Overview", href: "/admin", icon: LayoutGrid },
  { name: "Users", href: "/admin/users", icon: Users },
  { name: "Plans", href: "/admin/plans", icon: Tag },
  { name: "Vouchers", href: "/admin/vouchers", icon: Ticket },
  { name: "Sessions", href: "/admin/sessions", icon: Radio },
  { name: "Payments", href: "/admin/payments", icon: CreditCard },
];

const INFRA_NAV: NavItem[] = [
  { name: "Routers", href: "/admin/routers", icon: RouterIcon },
  { name: "Settings", href: "/admin/settings", icon: Settings },
];

const PLATFORM_NAV: NavItem[] = [
  { name: "Operators", href: "/admin/operators", icon: Building2 },
];

const ALL_NAV = [...PRIMARY_NAV, ...INFRA_NAV, ...PLATFORM_NAV];

function isNavActive(pathname: string, href: string): boolean {
  const currentPath = pathname.replace(/\/+$/, "") || "/";
  const itemHref = href.replace(/\/+$/, "") || "/";
  return (
    currentPath === itemHref ||
    (itemHref !== "/admin" && currentPath.startsWith(itemHref))
  );
}

const AdminDashboard: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingStatus | null>(null);
  const [statsError, setStatsError] = useState(false);
  const [subscriptionLocked, setSubscriptionLocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { user, loading: authLoading, logout } = useAuth();
  const { adminEndpoints } = useRuntime();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.documentElement.classList.add("admin-scrollbar");
    return () => {
      document.documentElement.classList.remove("admin-scrollbar");
    };
  }, []);

  const fetchDashboardStats = useCallback(
    async (showRefreshing = false) => {
      try {
        if (showRefreshing) setRefreshing(true);
        setStatsError(false);
        const [data, onboardingData] = await Promise.all([
          adminEndpoints.getDashboardStats(),
          adminEndpoints.getOnboardingStatus?.().catch(() => null) ??
            Promise.resolve(null),
        ]);
        setStats(data);
        setOnboarding(onboardingData);
      } catch (error: unknown) {
        if (
          isHttpError(error) &&
          (error.status === 402 ||
            (typeof error.payload === "object" &&
              error.payload !== null &&
              (error.payload as { code?: string }).code ===
                "SUBSCRIPTION_LOCKED"))
        ) {
          setSubscriptionLocked(true);
          navigate("/admin/settings?tab=billing", { replace: true });
          return;
        }
        setStatsError(true);
        toast.error(getErrorMessage(error, "Failed to load dashboard stats"));
      } finally {
        setLoading(false);
        if (showRefreshing) setRefreshing(false);
      }
    },
    [adminEndpoints, navigate]
  );

  useEffect(() => {
    if (!authLoading && user) {
      if (
        user.subscriptionStatus === "SOFT_LOCKED" ||
        user.subscriptionStatus === "SUSPENDED"
      ) {
        setSubscriptionLocked(true);
        setLoading(false);
        const tab = new URLSearchParams(location.search).get("tab");
        if (
          !location.pathname.startsWith("/admin/settings") ||
          tab !== "billing"
        ) {
          navigate("/admin/settings?tab=billing", { replace: true });
        }
        return;
      }
      setSubscriptionLocked(false);
      void fetchDashboardStats();
    }
  }, [
    authLoading,
    user,
    location.pathname,
    location.search,
    navigate,
    fetchDashboardStats,
  ]);

  const handleLogout = () => {
    logout();
    navigate("/admin/login");
    toast.success("Logged out successfully");
  };

  const handleRefresh = () => {
    fetchDashboardStats(true);
  };

  const activeNav =
    ALL_NAV.find((item) => isNavActive(location.pathname, item.href)) ||
    PRIMARY_NAV[0];
  const displayName = user?.email || user?.phone || "Admin";
  const initials = (user?.email || user?.phone || "A")[0].toUpperCase();
  const operatorDisplayName = user?.operatorName?.trim() || undefined;

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-admin-canvas text-admin-text flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 rounded-full border-2 border-admin-border border-t-admin-accent animate-spin" />
          <span className="text-xs font-mono uppercase tracking-[0.06em] text-admin-text-muted">
            Loading dashboard…
          </span>
        </div>
      </div>
    );
  }

  const renderNavLink = (item: NavItem) => {
    const active = isNavActive(location.pathname, item.href);
    const Icon = item.icon;

    return (
      <Link
        key={item.href}
        to={item.href}
        title={sidebarCollapsed ? item.name : undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => setSidebarOpen(false)}
        className={`flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors duration-150 border-l-2 ${
          sidebarCollapsed ? "px-3 py-2 lg:justify-center lg:px-2" : "px-3 py-2"
        } ${
          active
            ? "bg-admin-surface text-admin-text border-admin-accent"
            : "border-transparent text-admin-text-muted hover:bg-admin-surface/60 hover:text-admin-text"
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className={sidebarCollapsed ? "truncate lg:hidden" : "truncate"}>
          {item.name}
        </span>
      </Link>
    );
  };

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed left-0 top-0 h-full bg-admin-canvas border-r border-admin-border z-50 flex flex-col justify-between transition-all duration-150 select-none ${
          sidebarCollapsed ? "w-56 lg:w-14" : "w-56"
        } ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="flex flex-col min-h-0">
          <div
            className={`h-12 border-b border-admin-border flex items-center ${
              sidebarCollapsed
                ? "justify-between px-4 lg:justify-center lg:px-2"
                : "justify-between px-4"
            }`}
          >
            <Link to="/admin" className="min-w-0">
              <MajalLogo
                label={operatorDisplayName}
                wordmarkClassName={
                  sidebarCollapsed
                    ? "flex items-baseline gap-1.5 min-w-0 lg:hidden"
                    : "flex items-baseline gap-1.5 min-w-0"
                }
              />
            </Link>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1 text-admin-text-muted hover:text-admin-text rounded-md"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex flex-col gap-1 p-2">
            {PRIMARY_NAV.map(renderNavLink)}
            <div className="my-2 h-px bg-admin-border mx-1" />
            {INFRA_NAV.map(renderNavLink)}
            {user?.role === "PLATFORM_ADMIN" && (
              <>
                <div className="my-2 h-px bg-admin-border mx-1" />
                {PLATFORM_NAV.map(renderNavLink)}
              </>
            )}
          </nav>
        </div>

        <div className="p-2 border-t border-admin-border hidden lg:block">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            className={`flex items-center w-full rounded-lg text-[11px] font-mono uppercase tracking-[0.06em] text-admin-text-muted hover:text-admin-text hover:bg-admin-surface transition-colors duration-150 ${
              sidebarCollapsed
                ? "justify-center p-2"
                : "justify-between px-3 py-2"
            }`}
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
          >
            {!sidebarCollapsed && <span>Collapse</span>}
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>
      </aside>

      <div
        className={`transition-all duration-150 ${
          sidebarCollapsed ? "lg:ml-14" : "lg:ml-56"
        }`}
      >
        <header className="h-12 bg-admin-canvas border-b border-admin-border sticky top-0 z-30">
          <div className="h-full flex items-center justify-between px-4 lg:px-8 gap-4">
            <div className="flex items-center gap-2.5 min-w-0 text-[13px]">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-1.5 text-admin-text-muted hover:text-admin-text hover:bg-admin-surface rounded-md transition-colors"
                aria-label="Open sidebar"
              >
                <Menu className="w-4 h-4" />
              </button>

              <span className="text-admin-text-muted hidden sm:inline truncate max-w-[200px]">
                {operatorDisplayName || "Majal ISP"}
              </span>
              <span className="text-admin-border-strong hidden sm:inline">
                /
              </span>
              <span className="text-admin-text-muted">Admin</span>
              <span className="text-admin-border-strong">/</span>
              <span className="text-admin-text font-medium truncate">
                {activeNav.name}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-admin-text-secondary hover:text-admin-text hover:bg-admin-surface transition-colors duration-150"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>

              <div
                title={displayName}
                className="w-7 h-7 rounded-full bg-admin-accent text-admin-accent-on font-semibold text-xs flex items-center justify-center select-none"
              >
                {initials}
              </div>
            </div>
          </div>
        </header>

        <main className="min-h-[calc(100vh-3rem)]">
          <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-8">
            {subscriptionLocked ? (
              <div className="mb-6 p-4 rounded-panel bg-admin-danger-bg border border-admin-danger/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-admin-danger">
                  <span className="font-semibold">
                    Subscription Soft-Locked:
                  </span>{" "}
                  Renew your ₦8,000 / 30-day pass to restore dashboard access
                  and captive-portal purchases.
                </div>
                <Link
                  to="/admin/settings?tab=billing"
                  className="self-start sm:self-auto px-3 py-1.5 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 shrink-0"
                >
                  Go to Billing
                </Link>
              </div>
            ) : (
              <OnboardingChecklist status={onboarding} />
            )}
            <Routes>
              <Route
                path="/"
                element={
                  <DashboardOverview
                    stats={stats}
                    statsError={statsError}
                    onRefresh={handleRefresh}
                    refreshing={refreshing}
                  />
                }
              />
              <Route path="/users" element={<UsersManagement />} />
              <Route path="/plans" element={<PlansManagement />} />
              <Route
                path="/vouchers"
                element={
                  <VouchersManagement
                    operatorName={operatorDisplayName}
                    operatorSlug={onboarding?.operatorSlug}
                  />
                }
              />
              <Route path="/sessions" element={<SessionsManagement />} />
              <Route path="/payments" element={<PaymentsManagement />} />
              <Route path="/routers" element={<RoutersManagement />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route
                path="/operators"
                element={
                  user?.role === "PLATFORM_ADMIN" ? (
                    <PlatformOperatorsManagement />
                  ) : (
                    <Navigate to="/admin" replace />
                  )
                }
              />
            </Routes>
          </div>
        </main>
      </div>
    </div>
  );
};

export default AdminDashboard;
