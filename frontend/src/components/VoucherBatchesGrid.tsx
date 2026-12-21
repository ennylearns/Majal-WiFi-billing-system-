import React from "react";
import { Layers, Loader2, Printer, Trash2 } from "lucide-react";
import type { VoucherBatch } from "../types";
import { formatVoucherPrice } from "./voucherQrUrl";

interface VoucherBatchesGridProps {
  batches: VoucherBatch[];
  printingBatchId: string | null;
  formatDateTime: (value: string | null | undefined) => string;
  onPrintBatchUnused: (batch: VoucherBatch) => void;
  onRequestDeleteBatchUnused: (batch: VoucherBatch) => void;
  onViewBatchCodes: (batchId: string) => void;
}

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

const VoucherBatchesGrid: React.FC<VoucherBatchesGridProps> = ({
  batches,
  printingBatchId,
  formatDateTime,
  onPrintBatchUnused,
  onRequestDeleteBatchUnused,
  onViewBatchCodes,
}) => {
  if (batches.length === 0) {
    return (
      <div
        className={`${ELEVATED_CARD} p-12 flex flex-col items-center justify-center text-center gap-3`}
      >
        <Layers className="w-8 h-8 text-admin-text-muted" />
        <div>
          <p className="text-[14px] font-medium text-admin-text">
            No voucher batches yet
          </p>
          <p className="text-[13px] text-admin-text-muted mt-1">
            Batches appear here whenever you generate prepaid codes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {batches.map((batch) => (
        <div
          key={batch.id}
          className={`${ELEVATED_CARD} p-5 flex flex-col justify-between gap-4`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[15px] font-semibold text-admin-text">
                {batch.plan?.name ?? "Unknown Plan"}
              </h2>
              <p className="text-xs text-admin-text-muted mt-0.5">
                {batch.router?.name ?? "Unknown Router"} ·{" "}
                {formatDateTime(batch.createdAt)}
              </p>
            </div>
            {batch.plan && (
              <span className="text-xs font-mono tabular-nums text-admin-text-secondary">
                {formatVoucherPrice(batch.plan.price)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="text-admin-text font-medium">
              {batch.totalCount} codes
            </span>
            <span className="text-admin-text-secondary">
              {batch.unusedCount} ready
            </span>
            <span className="text-admin-accent">
              {batch.redeemedCount} redeemed
            </span>
            {batch.expiredCount > 0 && (
              <span className="text-admin-warning">
                {batch.expiredCount} expired
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-admin-border">
            <span className="text-xs text-admin-text-muted">
              Expires: {formatDateTime(batch.expiresAt)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  batch.unusedCount === 0 || printingBatchId === batch.id
                }
                onClick={() => onPrintBatchUnused(batch)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors disabled:opacity-50"
              >
                {printingBatchId === batch.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                <span>Print unused</span>
              </button>
              {batch.unusedCount + batch.expiredCount > 0 && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteBatchUnused(batch)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-control bg-admin-danger-bg border border-admin-danger/30 text-xs font-medium text-admin-danger hover:border-admin-danger transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete unused</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onViewBatchCodes(batch.id)}
                className="px-3 py-1.5 rounded-control bg-admin-control border border-admin-border text-xs font-medium text-admin-text hover:border-admin-border-strong transition-colors"
              >
                View codes
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

export default VoucherBatchesGrid;
