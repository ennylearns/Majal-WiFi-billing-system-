import React, { useEffect, useState } from "react";
import { AlertCircle, ExternalLink, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import type { AdminEndpoints } from "../modules/http";
import type { OperatorBillingSummary } from "../types";
import {
  formatSubscriptionDate,
  getSubscriptionStatusBadgeClass,
} from "../utils/subscriptionDisplay";

export interface SettingsBillingTabProps {
  endpoints: Pick<
    AdminEndpoints,
    "getBillingSummary" | "initiateBillingCheckout"
  >;
  onBillingStatusLoaded?: (status: OperatorBillingSummary["status"]) => void;
}

const SettingsBillingTab: React.FC<SettingsBillingTabProps> = ({
  endpoints,
  onBillingStatusLoaded,
}) => {
  const [billingSummary, setBillingSummary] =
    useState<OperatorBillingSummary | null>(null);
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [initiatingCheckout, setInitiatingCheckout] = useState(false);
  const [checkoutLink, setCheckoutLink] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingBilling(true);
    setBillingError(null);
    endpoints
      .getBillingSummary()
      .then((data) => {
        if (cancelled) return;
        setBillingSummary(data);
        setLoadingBilling(false);
        onBillingStatusLoaded?.(data.status);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setBillingError(
          err instanceof Error ? err.message : "Failed to load billing summary"
        );
        setLoadingBilling(false);
      });
    return () => {
      cancelled = true;
    };
  }, [endpoints, onBillingStatusLoaded]);

  const handleRenewSubscription = async () => {
    setInitiatingCheckout(true);
    setBillingError(null);
    try {
      const result = await endpoints.initiateBillingCheckout();
      if (result.authorizationUrl) {
        setCheckoutLink(result.authorizationUrl);
        window.open(result.authorizationUrl, "_blank", "noopener,noreferrer");
      } else {
        toast.success(`Checkout initiated: ${result.reference}`);
      }
    } catch (err: unknown) {
      setBillingError(
        err instanceof Error
          ? err.message
          : "Failed to initiate subscription checkout"
      );
    } finally {
      setInitiatingCheckout(false);
    }
  };

  return (
    <div className="space-y-6">
      {loadingBilling && !billingSummary ? (
        <div className="py-10 flex items-center gap-2 text-xs text-admin-text-muted">
          <Loader2 className="w-4 h-4 animate-spin text-admin-accent" />
          <span>Loading subscription billing…</span>
        </div>
      ) : billingError && !billingSummary ? (
        <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
          {billingError}
        </div>
      ) : billingSummary ? (
        <>
          {(billingSummary.status === "SOFT_LOCKED" ||
            billingSummary.status === "SUSPENDED") && (
            <div className="p-4 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Your subscription is soft-locked.</p>
                <p className="mt-0.5 opacity-90">
                  New captive-portal purchases and dashboard actions are paused
                  until you renew. Active WiFi sessions and WireGuard tunnels
                  remain untouched.
                </p>
              </div>
            </div>
          )}

          {billingSummary.status === "GRACE" && (
            <div className="p-4 rounded-control bg-admin-warning-bg border border-admin-warning/30 text-xs text-admin-warning flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Grace period active</p>
                <p className="mt-0.5 opacity-90">
                  Renew before{" "}
                  {formatSubscriptionDate(billingSummary.graceEndsAt)} to avoid
                  Soft Lock.
                </p>
              </div>
            </div>
          )}

          <div className="p-5 rounded-panel bg-admin-surface border border-admin-border space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-muted">
                  Platform Subscription
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="font-display text-lg font-semibold text-admin-text">
                    ₦{billingSummary.priceNgn.toLocaleString()} /{" "}
                    {billingSummary.periodDays} Days
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-badge border text-[11px] font-mono uppercase tracking-[0.04em] ${getSubscriptionStatusBadgeClass(
                      billingSummary.status
                    )}`}
                  >
                    {billingSummary.status}
                  </span>
                </div>
              </div>

              {billingSummary.status !== "EXEMPT" && (
                <button
                  type="button"
                  onClick={() => void handleRenewSubscription()}
                  disabled={initiatingCheckout}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                >
                  {initiatingCheckout && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Renew ₦8,000 / 30 Days
                </button>
              )}
            </div>

            {checkoutLink && (
              <div className="p-3 rounded-control bg-admin-control border border-admin-border flex items-center justify-between gap-3 text-xs">
                <span className="text-admin-text-secondary">
                  Platform Bachs.io checkout ready:
                </span>
                <a
                  href={checkoutLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-admin-accent hover:underline font-medium shrink-0"
                >
                  Open Checkout
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {billingError && (
              <div className="p-3 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs text-admin-danger">
                {billingError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-admin-border">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                  {billingSummary.subscriptionExpiresAt
                    ? "Subscription Expires"
                    : "Trial Ends"}
                </div>
                <div className="mt-1 text-sm font-medium text-admin-text">
                  {billingSummary.status === "EXEMPT"
                    ? "Exempt"
                    : formatSubscriptionDate(
                        billingSummary.subscriptionExpiresAt ??
                          billingSummary.trialEndsAt
                      )}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                  Router Quota
                </div>
                <div className="mt-1 text-sm font-medium font-mono text-admin-text">
                  {billingSummary.routerCount} / {billingSummary.maxRouters}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.04em] text-admin-text-muted">
                  Grace Deadline
                </div>
                <div className="mt-1 text-sm font-medium text-admin-text">
                  {formatSubscriptionDate(billingSummary.graceEndsAt)}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-panel bg-admin-surface border border-admin-border overflow-hidden">
            <div className="px-4 py-3 border-b border-admin-border text-[11px] font-mono uppercase tracking-[0.05em] text-admin-text-secondary">
              Subscription Payment History
            </div>
            {billingSummary.payments.length === 0 ? (
              <div className="px-4 py-6 text-xs text-admin-text-muted">
                No subscription payments recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-admin-canvas text-[11px] font-mono uppercase text-admin-text-secondary border-b border-admin-border">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Reference</th>
                      <th className="px-4 py-2.5">Amount</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-admin-border">
                    {billingSummary.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 text-admin-text-secondary">
                          {formatSubscriptionDate(p.paidAt ?? p.createdAt)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-admin-text">
                          {p.providerReference || p.id.slice(0, 8)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-admin-text">
                          ₦{p.amount.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-admin-text-secondary">
                          {p.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};

export default SettingsBillingTab;
