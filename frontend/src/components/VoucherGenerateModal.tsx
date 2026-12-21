import React, { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, X } from "lucide-react";
import type { GenerateVoucherBatchPayload, Plan, Router } from "../types";
import { formatVoucherPrice } from "./voucherQrUrl";

interface VoucherGenerateModalProps {
  activePlans: Plan[];
  activeRouters: Router[];
  generating: boolean;
  onClose: () => void;
  onSubmit: (payload: GenerateVoucherBatchPayload) => Promise<void>;
}

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

const QUANTITY_PRESETS = [10, 25, 50, 100];

const VoucherGenerateModal: React.FC<VoucherGenerateModalProps> = ({
  activePlans,
  activeRouters,
  generating,
  onClose,
  onSubmit,
}) => {
  const defaultPlan = activePlans[0];
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [selectedPlanId, setSelectedPlanId] = useState(defaultPlan?.id ?? "");
  const [selectedRouterId, setSelectedRouterId] = useState(
    defaultPlan?.routerId ?? activeRouters[0]?.id ?? ""
  );
  const [quantityInput, setQuantityInput] = useState("10");
  const [expiresAtInput, setExpiresAtInput] = useState("");

  const selectedPlan = useMemo(
    () => activePlans.find((p) => p.id === selectedPlanId) ?? null,
    [activePlans, selectedPlanId]
  );

  const inheritedRouter = useMemo(() => {
    if (!selectedPlan?.routerId) return null;
    return (
      activeRouters.find((r) => r.id === selectedPlan.routerId) ??
      (selectedPlan.router
        ? {
            id: selectedPlan.router.id,
            name: selectedPlan.router.name,
            location: selectedPlan.router.location,
          }
        : null)
    );
  }, [selectedPlan, activeRouters]);

  const handlePlanChange = (planId: string) => {
    setSelectedPlanId(planId);
    const plan = activePlans.find((p) => p.id === planId);
    if (plan?.routerId) {
      setSelectedRouterId(plan.routerId);
    } else {
      setSelectedRouterId((prev) => prev || activeRouters[0]?.id || "");
    }
  };

  const parsedQuantity = Number(quantityInput);
  const quantityValid =
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= 1000;

  const effectiveRouterId = selectedPlan?.routerId || selectedRouterId;
  const canProceedToStep2 = Boolean(selectedPlanId && effectiveRouterId);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (wizardStep !== 2) {
      if (canProceedToStep2) {
        setWizardStep(2);
      }
      return;
    }
    if (!canProceedToStep2 || !quantityValid) return;
    const expiresAtIso = expiresAtInput
      ? new Date(expiresAtInput).toISOString()
      : null;
    await onSubmit({
      planId: selectedPlanId,
      routerId: effectiveRouterId,
      quantity: parsedQuantity,
      expiresAt: expiresAtIso,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="generate-vouchers-title"
        className={`${ELEVATED_CARD} w-full max-w-lg overflow-hidden`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-admin-border">
          <div>
            <h2
              id="generate-vouchers-title"
              className="font-display text-base font-semibold text-admin-text"
            >
              Generate vouchers
            </h2>
            <p className="text-xs font-mono uppercase tracking-[0.05em] text-admin-text-muted mt-0.5">
              Step {wizardStep} of 2 ·{" "}
              {wizardStep === 1 ? "Plan & Router" : "Quantity & Expiry"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5">
          {wizardStep === 1 ? (
            <div key="wizard-step-1" className="space-y-5">
              <div className="space-y-1.5">
                <label
                  htmlFor="voucher-plan-select"
                  className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                >
                  Plan
                </label>
                <select
                  id="voucher-plan-select"
                  value={selectedPlanId}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  required
                  className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                >
                  <option value="">Select an active plan</option>
                  {activePlans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} — {formatVoucherPrice(plan.price)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedPlan?.routerId ? (
                <div className="p-3 rounded-control bg-admin-canvas border border-admin-border text-xs text-admin-text-secondary">
                  <span className="font-mono uppercase tracking-[0.05em] text-admin-text-muted block mb-1">
                    Router (Inherited from plan)
                  </span>
                  <span className="text-[13px] text-admin-text font-medium">
                    {inheritedRouter
                      ? `${inheritedRouter.name} — ${inheritedRouter.location}`
                      : selectedPlan.routerId}
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="voucher-router-select"
                    className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                  >
                    Router
                  </label>
                  <select
                    id="voucher-router-select"
                    value={selectedRouterId}
                    onChange={(e) => setSelectedRouterId(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                  >
                    <option value="">Select a router</option>
                    {activeRouters.map((router) => (
                      <option key={router.id} value={router.id}>
                        {router.name} — {router.location}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-admin-border">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong"
                >
                  Cancel
                </button>
                <button
                  key="wizard-next-btn"
                  type="button"
                  disabled={!canProceedToStep2}
                  onClick={(event) => {
                    event.preventDefault();
                    setWizardStep(2);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div key="wizard-step-2" className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="voucher-quantity-input"
                  className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                >
                  Quantity
                </label>
                <input
                  id="voucher-quantity-input"
                  type="number"
                  min={1}
                  max={1000}
                  value={quantityInput}
                  onChange={(e) => setQuantityInput(e.target.value)}
                  required
                  className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text tabular-nums focus:outline-none focus:border-admin-border-strong"
                />
                <div className="flex items-center gap-1.5">
                  {QUANTITY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuantityInput(String(preset))}
                      className="px-2.5 py-1 rounded-badge bg-admin-canvas border border-admin-border text-xs font-mono tabular-nums text-admin-text-secondary hover:text-admin-text hover:border-admin-border-strong"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-admin-text-muted">
                  Between 1 and 1,000 unique 4-character codes per batch.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="voucher-expiry-input"
                  className="block text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary"
                >
                  Expiry date (Optional)
                </label>
                <input
                  id="voucher-expiry-input"
                  type="datetime-local"
                  value={expiresAtInput}
                  onChange={(e) => setExpiresAtInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-control bg-admin-control border border-admin-border text-[13px] text-admin-text focus:outline-none focus:border-admin-border-strong"
                />
                <p className="text-xs text-admin-text-muted">
                  Unused codes past this date cannot be redeemed.
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-admin-border">
                <button
                  type="button"
                  onClick={() => setWizardStep(1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <button
                  key="wizard-submit-btn"
                  type="submit"
                  disabled={generating || !quantityValid}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-admin-accent text-admin-accent-on text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
                >
                  {generating && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    Generate {quantityValid ? parsedQuantity : ""}{" "}
                    {parsedQuantity === 1 ? "voucher" : "vouchers"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default VoucherGenerateModal;
