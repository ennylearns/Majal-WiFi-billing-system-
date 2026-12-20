import React from "react";
import { Loader2, X } from "lucide-react";
import type { Voucher, VoucherBatch } from "../types";

export type DeleteConfirmationState =
  | { kind: "single"; voucher: Voucher }
  | { kind: "bulk"; vouchers: Voucher[] }
  | { kind: "batch"; batch: VoucherBatch };

interface VoucherDeleteConfirmModalProps {
  confirmation: DeleteConfirmationState;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const ELEVATED_CARD =
  "bg-admin-surface border border-admin-border rounded-[10px] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]";

const VoucherDeleteConfirmModal: React.FC<VoucherDeleteConfirmModalProps> = ({
  confirmation,
  deleting,
  onCancel,
  onConfirm,
}) => {
  const description =
    confirmation.kind === "single"
      ? `Permanently delete unused voucher ${confirmation.voucher.code}? This cannot be undone.`
      : confirmation.kind === "bulk"
        ? `Permanently delete ${confirmation.vouchers.length} selected unused voucher${confirmation.vouchers.length === 1 ? "" : "s"}? Redeemed vouchers will not be affected.`
        : `Permanently delete all ${confirmation.batch.unusedCount + confirmation.batch.expiredCount} unused voucher${confirmation.batch.unusedCount + confirmation.batch.expiredCount === 1 ? "" : "s"} in this ${confirmation.batch.plan?.name ?? "voucher"} batch? Already-redeemed vouchers will remain intact.`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-vouchers-title"
        className={`${ELEVATED_CARD} w-full max-w-md overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-admin-border flex items-center justify-between">
          <h2
            id="confirm-delete-vouchers-title"
            className="font-display text-base font-semibold text-admin-text"
          >
            Delete unused{" "}
            {confirmation.kind === "single" ? "voucher" : "vouchers"}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="p-1.5 rounded-control text-admin-text-muted hover:text-admin-text hover:bg-admin-control"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-[13px] text-admin-text-secondary">{description}</p>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-admin-border">
            <button
              type="button"
              disabled={deleting}
              onClick={onCancel}
              className="px-3.5 py-2 rounded-control bg-admin-control border border-admin-border text-[13px] font-medium text-admin-text hover:border-admin-border-strong disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={onConfirm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-admin-danger text-white text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
            >
              {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirm delete</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VoucherDeleteConfirmModal;
