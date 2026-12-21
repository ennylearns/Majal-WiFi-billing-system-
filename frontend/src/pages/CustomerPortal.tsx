import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Loader2,
  MapPin,
  Phone,
  Ticket,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { formatCurrency, formatDuration } from "../utils/formatters";
import { useCaptivePortal } from "../hooks/useCaptivePortal";
import { useAuth } from "../hooks/useAuth";
import { MajalLogo, MajalMark } from "../components/MajalLogo";

const CustomerPortal: React.FC = () => {
  const {
    branding,
    portalNotFound,
    routers,
    selectedRouter,
    displayedPlans,
    isChangingLocation,
    unrecognizedParam,
    loadingData,
    selectedPlan,
    session,
    checkout,
    trialStatus,
    trialCountdown,
    trialLoading,
    trialExpiredBanner,
    guestContact,
    activeTab,
    voucherCode,
    voucherSubmitting,
    voucherError,
    selectRouter,
    setChangingLocation,
    selectPlan,
    pay,
    setGuestContact,
    submitGuestContact,
    dismissGuestContact,
    startTrial,
    dismissPayment,
    setActiveTab,
    setVoucherCode,
    redeemVoucher,
    dismissVoucherSession,
  } = useCaptivePortal();

  const { isAdmin } = useAuth();
  const [copiedVoucher, setCopiedVoucher] = useState(false);

  const handleCopyVoucherCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopiedVoucher(true);
      window.setTimeout(() => setCopiedVoucher(false), 2000);
    } catch {
      return;
    }
  };

  useEffect(() => {
    document.documentElement.classList.add("admin-scrollbar");
    return () => {
      document.documentElement.classList.remove("admin-scrollbar");
    };
  }, []);

  const isCheckoutBusy =
    checkout.phase === "initiating" ||
    checkout.phase === "redirecting" ||
    checkout.phase === "verifying";

  const activePlan = selectedPlan ?? displayedPlans[0] ?? null;
  const freeTrialEnabled =
    (branding?.freeTrialEnabled ?? true) &&
    trialStatus?.freeTrialEnabled !== false;
  const trialDurationMinutes =
    branding?.freeTrialDurationMinutes ?? trialStatus?.durationMinutes ?? 10;
  const isPaidSessionActive = session?.kind === "paid";
  const isServiceUnavailable =
    Boolean(branding?.serviceUnavailable) ||
    branding?.subscriptionStatus === "SOFT_LOCKED" ||
    branding?.subscriptionStatus === "SUSPENDED";

  const formatExpiry = (dateStr?: string) => {
    if (!dateStr) return "Active";
    try {
      const d = new Date(dateStr);
      return d.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="admin-shell min-h-screen bg-admin-canvas text-admin-text antialiased flex flex-col justify-between px-4 py-8 sm:py-12">
      <div className="w-full max-w-[440px] mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3">
          {branding ? (
            <div className="flex items-center gap-2.5 min-w-0">
              {branding.logoUrl ? (
                <img
                  src={branding.logoUrl}
                  alt={branding.name}
                  className="w-7 h-7 rounded object-contain bg-admin-surface border border-admin-border shrink-0"
                />
              ) : (
                <MajalMark className="w-6 h-6" />
              )}
              <span className="font-display font-semibold text-sm text-admin-text tracking-tight truncate">
                {branding.name}
              </span>
            </div>
          ) : (
            <MajalLogo />
          )}

          {!portalNotFound && (
            <button
              type="button"
              onClick={() => setChangingLocation(!isChangingLocation)}
              aria-label="Change location"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-surface border border-admin-border text-xs text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-admin-accent shrink-0" />
              <span className="truncate max-w-[160px]">
                {selectedRouter
                  ? selectedRouter.location || selectedRouter.name
                  : "Select location"}
              </span>
              <ChevronDown className="w-3 h-3 text-admin-text-muted shrink-0" />
            </button>
          )}
        </div>

        {isChangingLocation && (
          <div className="rounded-[10px] bg-admin-surface border border-admin-border divide-y divide-admin-border overflow-hidden">
            {routers.length > 0 ? (
              routers.map((r) => {
                const isSelected = selectedRouter?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => selectRouter(r.id)}
                    className="w-full px-4 py-3 text-left flex items-center justify-between hover:bg-admin-control transition-colors"
                  >
                    <div>
                      <div className="text-xs font-medium text-admin-text">
                        {r.location || r.name}
                      </div>
                      <div className="text-[11px] text-admin-text-muted">
                        {r.name}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-admin-accent" />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="px-4 py-3 text-xs text-admin-text-muted">
                No locations available.
              </div>
            )}
          </div>
        )}

        {session?.kind === "trial" && !trialCountdown.isExpired && (
          <div
            role="status"
            aria-live="polite"
            aria-label="Trial countdown"
            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-control border text-xs ${
              trialCountdown.isWarning
                ? "bg-admin-danger-bg border-admin-danger/30 text-admin-danger"
                : "bg-admin-warning-bg border-admin-warning/30 text-admin-warning"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {trialCountdown.isWarning
                  ? "Free trial ending soon"
                  : "Free trial active"}
              </span>
            </div>
            <span
              className={`font-mono font-semibold tabular-nums shrink-0 ${
                trialCountdown.isWarning ? "animate-pulse" : ""
              }`}
              data-testid="trial-countdown"
            >
              {trialCountdown.display}
            </span>
          </div>
        )}

        {trialExpiredBanner && trialStatus?.status !== "ELIGIBLE" && (
          <div
            role="alert"
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger"
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Free trial ended — pick a plan below to reconnect.</span>
          </div>
        )}

        {isPaidSessionActive && (
          <div
            data-testid="paid-plan-active-banner"
            className="px-3.5 py-3 rounded-control bg-admin-accent-bg/60 border border-admin-accent/40 text-xs space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Wifi className="w-4 h-4 text-admin-accent shrink-0" />
                <div className="min-w-0">
                  <span className="font-medium text-admin-text block">
                    Connected · {session.planName}
                  </span>
                  <span className="text-admin-text-muted text-[11px] font-mono tabular-nums">
                    Expires {formatExpiry(session.endTime)}
                  </span>
                </div>
              </div>
              {session.voucherCode && (
                <button
                  type="button"
                  onClick={dismissVoucherSession}
                  aria-label="Dismiss voucher"
                  className="p-1 text-admin-text-muted hover:text-admin-text rounded-control transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {session.transferred && (
              <div
                role="status"
                data-testid="voucher-transferred-notice"
                className="flex items-center gap-2 px-2.5 py-2 rounded-control bg-admin-canvas/60 border border-admin-accent/30 text-[11px] text-admin-text-secondary"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                <span>
                  Voucher transferred to this device — previous device disconnected.
                </span>
              </div>
            )}
            {session.voucherCode && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-admin-accent/20">
                <div className="flex items-center gap-2 min-w-0">
                  <Ticket className="w-3.5 h-3.5 text-admin-accent shrink-0" />
                  <span className="text-admin-text-secondary">Voucher</span>
                  <code
                    data-testid="active-voucher-code"
                    className="font-mono font-semibold tracking-wider text-admin-text bg-admin-canvas/60 px-2 py-0.5 rounded-badge border border-admin-border"
                  >
                    {session.voucherCode}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyVoucherCode(session.voucherCode!)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-control bg-admin-control border border-admin-border text-[11px] font-medium text-admin-text hover:border-admin-border-strong transition-colors shrink-0"
                >
                  {copiedVoucher ? (
                    <>
                      <Check className="w-3 h-3 text-admin-accent" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {unrecognizedParam && (
          <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-control bg-admin-warning-bg border border-admin-warning/30 text-xs text-admin-warning">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Unknown location{" "}
              <code className="font-mono">{unrecognizedParam}</code>. Select
              your location to view plans.
            </span>
          </div>
        )}

        {!isPaidSessionActive && (
          <div className="space-y-4">
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-admin-text">
                Get online
              </h1>
              <p className="text-xs text-admin-text-muted">
                {activeTab === "voucher"
                  ? "Enter your 4-character voucher code to connect."
                  : "Pick a plan and pay to connect immediately."}
              </p>
            </div>

            {!portalNotFound && !isServiceUnavailable && (
              <div
                role="tablist"
                aria-label="Connection method"
                className="grid grid-cols-2 p-1 rounded-[10px] bg-admin-surface border border-admin-border"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "buy"}
                  onClick={() => setActiveTab("buy")}
                  className={`py-2 px-3 rounded-control text-xs font-medium transition-colors ${
                    activeTab === "buy"
                      ? "bg-admin-control text-admin-text border border-admin-border-strong"
                      : "text-admin-text-muted hover:text-admin-text"
                  }`}
                >
                  Buy a plan
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "voucher"}
                  onClick={() => setActiveTab("voucher")}
                  className={`py-2 px-3 rounded-control text-xs font-medium transition-colors ${
                    activeTab === "voucher"
                      ? "bg-admin-control text-admin-text border border-admin-border-strong"
                      : "text-admin-text-muted hover:text-admin-text"
                  }`}
                >
                  Use a voucher
                </button>
              </div>
            )}
          </div>
        )}

        {selectedRouter &&
          !isPaidSessionActive &&
          !isServiceUnavailable &&
          session?.kind !== "trial" &&
          trialStatus?.status !== "ACTIVE" &&
          freeTrialEnabled &&
          !portalNotFound && (
            <div className="flex items-center justify-between gap-3 py-3 border-y border-admin-border">
              <div className="min-w-0">
                <div className="text-xs font-medium text-admin-text">
                  {trialDurationMinutes}-minute free trial
                </div>
                <div className="text-[11px] text-admin-text-muted">
                  {trialStatus?.inCooldown
                    ? `Next free trial in ${trialStatus.remainingHours ?? 0}h ${trialStatus.remainingMinutes ?? 0}m`
                    : "Try the connection before you pay"}
                </div>
              </div>
              {!trialStatus?.inCooldown && (
                <button
                  type="button"
                  onClick={() => void startTrial()}
                  disabled={trialLoading}
                  className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border-strong text-xs font-medium text-admin-text hover:border-admin-text/40 disabled:opacity-40 transition-colors shrink-0"
                >
                  {trialLoading ? "Starting…" : "Try free"}
                </button>
              )}
            </div>
          )}

        {portalNotFound ? (
          <div className="py-10 px-5 rounded-[10px] bg-admin-surface border border-admin-border text-center space-y-2">
            <p className="text-sm font-medium text-admin-text">
              Portal not found
            </p>
            <p className="text-xs text-admin-text-muted">
              This WiFi portal link is invalid or no longer active.
            </p>
          </div>
        ) : isServiceUnavailable ? (
          <div className="py-8 px-5 rounded-[10px] bg-admin-surface border border-admin-border text-center space-y-2">
            <AlertTriangle className="w-6 h-6 text-admin-warning mx-auto" />
            <p className="text-sm font-semibold text-admin-text">
              Service temporarily unavailable
            </p>
            <p className="text-xs text-admin-text-muted">
              New plan purchases are currently paused. Existing active WiFi
              sessions remain unaffected.
            </p>
          </div>
        ) : isPaidSessionActive ? null : loadingData ? (
          <div className="py-12 flex flex-col items-center gap-2.5 text-admin-text-muted">
            <Loader2 className="w-5 h-5 animate-spin text-admin-accent" />
            <span className="text-xs font-mono uppercase tracking-[0.05em]">
              Loading plans…
            </span>
          </div>
        ) : !selectedRouter ? (
          <div className="py-10 px-5 rounded-[10px] bg-admin-surface border border-admin-border text-center space-y-3">
            <p className="text-xs text-admin-text-secondary">
              {activeTab === "voucher"
                ? "Choose your hotspot location to redeem a voucher."
                : "Choose your hotspot location to view available plans."}
            </p>
            <button
              type="button"
              onClick={() => setChangingLocation(true)}
              className="px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium"
            >
              Select location
            </button>
          </div>
        ) : activeTab === "voucher" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void redeemVoucher();
            }}
            className="p-5 rounded-[10px] bg-admin-surface border border-admin-border space-y-4"
          >
            <div>
              <label
                htmlFor="voucher-code"
                className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
              >
                Voucher code
              </label>
              <input
                id="voucher-code"
                name="voucherCode"
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                placeholder="e.g. A7K9"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                className={`w-full h-11 px-3.5 rounded-control bg-admin-control border font-mono text-base tracking-[0.18em] uppercase text-admin-text placeholder:text-admin-text-muted placeholder:tracking-normal placeholder:normal-case focus:outline-none transition-colors ${
                  voucherError
                    ? "border-admin-danger"
                    : "border-admin-border focus:border-admin-accent"
                }`}
              />
            </div>

            {voucherError && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3 py-2.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{voucherError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={voucherSubmitting}
              className="w-full h-10 rounded-control bg-admin-accent text-admin-accent-on text-sm font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
            >
              {voucherSubmitting && (
                <Loader2 className="w-4 h-4 animate-spin" />
              )}
              <span>{voucherSubmitting ? "Connecting…" : "Connect"}</span>
            </button>
          </form>
        ) : displayedPlans.length === 0 ? (
          <div className="py-10 px-5 rounded-[10px] bg-admin-surface border border-admin-border text-center space-y-3">
            <p className="text-xs text-admin-text-secondary">
              No plans available for{" "}
              {selectedRouter.location || selectedRouter.name}.
            </p>
            <button
              type="button"
              onClick={() => setChangingLocation(true)}
              className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text"
            >
              Change location
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[10px] bg-admin-surface border border-admin-border divide-y divide-admin-border overflow-hidden">
              {displayedPlans.map((plan) => {
                const isSelected = activePlan?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectPlan(plan)}
                    className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-4 transition-colors ${
                      isSelected
                        ? "bg-admin-accent-bg/40"
                        : "hover:bg-admin-control/50"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "border-admin-accent bg-admin-accent text-admin-accent-on"
                            : "border-admin-border-strong"
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-admin-text truncate">
                          {plan.name}
                        </div>
                        <div className="text-xs text-admin-text-muted">
                          {formatDuration(plan.duration)} ·{" "}
                          {plan.speedLimit || "Standard speed"} ·{" "}
                          {plan.dataLimit || "Unlimited"}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-admin-text shrink-0">
                      {formatCurrency(plan.price)}
                    </div>
                  </button>
                );
              })}
            </div>

            {activePlan && (
              <button
                type="button"
                disabled={isCheckoutBusy}
                onClick={() => void pay(activePlan)}
                className="w-full h-10 rounded-control bg-admin-accent text-admin-accent-on text-sm font-medium hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
              >
                {isCheckoutBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isCheckoutBusy
                    ? "Processing…"
                    : `Pay ${formatCurrency(activePlan.price)} for ${activePlan.name}`}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {(branding?.supportPhone || isAdmin) && (
        <footer className="w-full max-w-[440px] mx-auto pt-10 flex items-center justify-between gap-4 text-xs text-admin-text-muted">
          {branding?.supportPhone ? (
            <a
              href={`tel:${branding.supportPhone}`}
              className="inline-flex items-center gap-1.5 hover:text-admin-text transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-admin-text-muted" />
              <span>Support: {branding.supportPhone}</span>
            </a>
          ) : (
            <span />
          )}
          {isAdmin && (
            <Link
              to="/admin"
              className="hover:text-admin-text transition-colors"
            >
              Admin
            </Link>
          )}
        </footer>
      )}

      {guestContact.isOpen && (
        <div
          data-testid="identity-prompt-modal"
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
        >
          <div className="bg-admin-surface rounded-[10px] border border-admin-border w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-admin-border bg-admin-canvas flex items-center justify-between">
              <div>
                <h4 className="font-display text-sm font-semibold text-admin-text">
                  Your details
                </h4>
                <p className="text-xs text-admin-text-muted mt-0.5">
                  For your payment receipt and access confirmation.
                </p>
              </div>
              <button
                type="button"
                onClick={dismissGuestContact}
                aria-label="Close"
                className="p-1 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitGuestContact();
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="guest-phone"
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
                >
                  Phone Number
                </label>
                <input
                  id="guest-phone"
                  name="phone"
                  type="tel"
                  placeholder="08012345678"
                  value={guestContact.phone}
                  onChange={(e) => setGuestContact({ phone: e.target.value })}
                  className={`w-full h-9 px-3 rounded-control bg-admin-control border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none transition-colors ${
                    guestContact.errors.phone
                      ? "border-admin-danger"
                      : "border-admin-border focus:border-admin-accent"
                  }`}
                />
                {guestContact.errors.phone && (
                  <p className="text-xs text-admin-danger mt-1">
                    {guestContact.errors.phone}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="guest-email"
                  className="block text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="guest-email"
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  value={guestContact.email}
                  onChange={(e) => setGuestContact({ email: e.target.value })}
                  className={`w-full h-9 px-3 rounded-control bg-admin-control border text-[13px] text-admin-text placeholder:text-admin-text-muted focus:outline-none transition-colors ${
                    guestContact.errors.email
                      ? "border-admin-danger"
                      : "border-admin-border focus:border-admin-accent"
                  }`}
                />
                {guestContact.errors.email && (
                  <p className="text-xs text-admin-danger mt-1">
                    {guestContact.errors.email}
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
              >
                Continue to Payment
              </button>
            </form>
          </div>
        </div>
      )}

      {checkout.phase !== "idle" && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className="bg-admin-surface rounded-[10px] border border-admin-border w-full max-w-sm p-6 relative">
            <button
              type="button"
              onClick={dismissPayment}
              aria-label="Close"
              className="absolute top-4 right-4 p-1 text-admin-text-muted hover:text-admin-text hover:bg-admin-control rounded-control transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {(checkout.phase === "initiating" ||
              checkout.phase === "redirecting") && (
              <div className="py-6 text-center space-y-3">
                <Loader2 className="w-6 h-6 animate-spin text-admin-accent mx-auto" />
                <div>
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    Redirecting to Checkout
                  </h4>
                  <p className="text-xs text-admin-text-muted mt-1">
                    {checkout.plan.name || selectedPlan?.name} ·{" "}
                    {formatCurrency(checkout.plan.price)}
                  </p>
                </div>
              </div>
            )}

            {checkout.phase === "verifying" && (
              <div className="py-6 text-center space-y-3">
                <Loader2 className="w-6 h-6 animate-spin text-admin-accent mx-auto" />
                <div>
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    Confirming Payment
                  </h4>
                  <p className="text-xs text-admin-text-muted mt-1">
                    Verifying your payment and connecting your device.
                  </p>
                </div>
              </div>
            )}

            {checkout.phase === "cancelled" && (
              <div className="py-3 text-center space-y-4">
                <AlertTriangle className="w-6 h-6 text-admin-warning mx-auto" />
                <div>
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    Payment Cancelled
                  </h4>
                  <p className="text-xs text-admin-text-muted mt-1">
                    You can try again whenever you&apos;re ready.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissPayment}
                  className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  Try Again
                </button>
              </div>
            )}

            {checkout.phase === "completed" && (
              <div className="py-3 space-y-4">
                <div className="text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 text-admin-accent mx-auto" />
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    Internet Activated
                  </h4>
                </div>
                <div className="bg-admin-canvas border border-admin-border rounded-control p-3.5 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="text-admin-text-muted">Plan</span>
                    <span className="text-admin-text font-medium">
                      {session?.planName ||
                        checkout.plan?.name ||
                        selectedPlan?.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-admin-text-muted">Expires</span>
                    <span className="font-mono text-admin-text tabular-nums">
                      {formatExpiry(session?.endTime)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismissPayment();
                    selectPlan(null);
                  }}
                  className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  Start Browsing
                </button>
              </div>
            )}

            {checkout.phase === "failed" && (
              <div className="py-3 text-center space-y-4">
                <AlertCircle className="w-6 h-6 text-admin-danger mx-auto" />
                <div>
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    {checkout.message === "Online payments not yet configured"
                      ? "Payments Unavailable"
                      : "Payment Failed"}
                  </h4>
                  <p className="text-xs text-admin-text-muted mt-1">
                    {checkout.message || "Your payment could not be completed."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissPayment}
                  className="w-full h-9 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  {checkout.message === "Online payments not yet configured"
                    ? "Close"
                    : "Try Again"}
                </button>
              </div>
            )}

            {checkout.phase === "timeout" && (
              <div className="py-3 text-center space-y-4">
                <Clock className="w-6 h-6 text-admin-warning mx-auto" />
                <div>
                  <h4 className="font-display text-sm font-semibold text-admin-text">
                    Payment Verification Timeout
                  </h4>
                  <p className="text-xs text-admin-text-muted mt-1">
                    If you were debited, your access will activate shortly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissPayment}
                  className="w-full h-9 rounded-control bg-admin-control border border-admin-border text-admin-text text-xs font-medium"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerPortal;
