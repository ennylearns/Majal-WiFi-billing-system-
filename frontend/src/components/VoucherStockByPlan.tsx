import React from "react";
import type { VoucherStockByPlanItem } from "../types";
import { formatVoucherPrice } from "./voucherQrUrl";

interface VoucherStockByPlanProps {
  stockByPlan: VoucherStockByPlanItem[];
  planFilterId: string;
  onSelectPlan: (planId: string) => void;
  onClearPlanFilter: () => void;
}

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

const VoucherStockByPlan: React.FC<VoucherStockByPlanProps> = ({
  stockByPlan,
  planFilterId,
  onSelectPlan,
  onClearPlanFilter,
}) => {
  if (stockByPlan.length === 0) {
    return null;
  }

  return (
    <div className={`${ELEVATED_CARD} overflow-hidden`}>
      <div className="px-5 py-3.5 border-b border-admin-border flex items-center justify-between gap-2">
        <h2 className="text-xs font-mono uppercase tracking-[0.05em] text-admin-text-secondary">
          Stock by plan
        </h2>
        {planFilterId && (
          <button
            type="button"
            onClick={onClearPlanFilter}
            className="text-xs text-admin-accent hover:underline"
          >
            Show all plans
          </button>
        )}
      </div>

      <div className="divide-y divide-admin-border">
        {stockByPlan.map((item) => {
          const isSelected = planFilterId === item.planId;
          const unusedPct =
            item.total > 0 ? (item.unused / item.total) * 100 : 0;
          const redeemedPct =
            item.total > 0 ? (item.redeemed / item.total) * 100 : 0;
          const expiredPct =
            item.total > 0 ? (item.expired / item.total) * 100 : 0;

          return (
            <button
              key={item.planId}
              type="button"
              onClick={() => onSelectPlan(item.planId)}
              className={`w-full text-left px-5 py-3.5 transition-colors ${
                isSelected
                  ? "bg-admin-accent-bg/35 border-l-2 border-l-admin-accent"
                  : "hover:bg-admin-control/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-admin-text truncate">
                  {item.planName}
                </span>
                <span className="text-xs font-mono tabular-nums text-admin-text-muted shrink-0">
                  {formatVoucherPrice(item.planPrice)}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-admin-border overflow-hidden flex">
                {unusedPct > 0 && (
                  <div
                    className="bg-admin-accent h-full"
                    style={{ width: `${unusedPct}%` }}
                  />
                )}
                {redeemedPct > 0 && (
                  <div
                    className="bg-admin-text-secondary h-full"
                    style={{ width: `${redeemedPct}%` }}
                  />
                )}
                {expiredPct > 0 && (
                  <div
                    className="bg-admin-warning h-full"
                    style={{ width: `${expiredPct}%` }}
                  />
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-admin-text-muted">
                <span>{item.unused} ready</span>
                <span>
                  {item.redeemed} used
                  {item.expired > 0 ? ` · ${item.expired} expired` : ""}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default VoucherStockByPlan;
