import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { Settings, Wifi, CreditCard, Receipt } from "lucide-react";
import { useRuntime } from "../runtime";
import type { AdminEndpoints } from "../modules/http";
import {
  createHttpOperatorSettingsTransport,
  createOperatorSettingsModule,
} from "../modules/operator-settings";
import type { OperatorSettingsModule } from "../modules/operator-settings";
import SettingsGeneralTab from "./SettingsGeneralTab";
import SettingsGatewayTab from "./SettingsGatewayTab";
import SettingsBillingTab from "./SettingsBillingTab";
import SettingsRoutersTab from "./SettingsRoutersTab";

const SECTION_NAV = [
  { id: "general", name: "General", icon: Settings },
  { id: "payment-gateway", name: "Payment Gateway", icon: CreditCard },
  { id: "billing", name: "Billing", icon: Receipt },
  { id: "router", name: "Routers", icon: Wifi },
] as const;

type SectionId = (typeof SECTION_NAV)[number]["id"];

export interface SettingsPageProps {
  settingsModule?: OperatorSettingsModule;
  endpoints?: Pick<
    AdminEndpoints,
    | "getPaymentGatewaySettings"
    | "updatePaymentGatewaySettings"
    | "testPaymentGatewayConnection"
    | "getBillingSummary"
    | "initiateBillingCheckout"
  >;
}

const SettingsPage: React.FC<SettingsPageProps> = ({
  settingsModule,
  endpoints,
}) => {
  const { adminAuth, adminEndpoints, httpClient } = useRuntime();
  const resolvedEndpoints = endpoints ?? adminEndpoints;
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get("tab");
  const initialSection: SectionId =
    initialTabParam === "billing" ||
    initialTabParam === "payment-gateway" ||
    initialTabParam === "router"
      ? initialTabParam
      : "general";

  const [active, setActive] = useState<SectionId>(initialSection);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (
      tab === "billing" ||
      tab === "payment-gateway" ||
      tab === "router" ||
      tab === "general"
    ) {
      setActive(tab);
    }
  }, [searchParams]);

  const handleSelectSection = (id: SectionId) => {
    setActive(id);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id === "general") {
        next.delete("tab");
      } else {
        next.set("tab", id);
      }
      return next;
    });
  };

  const createDefaultModule = useCallback(
    () =>
      createOperatorSettingsModule({
        transport: createHttpOperatorSettingsTransport(httpClient),
        notifier: (notice) => {
          if (notice.level === "success") {
            toast.success(notice.message);
            return;
          }
          toast.error(notice.message);
        },
      }),
    [httpClient]
  );

  const [internalModule, setInternalModule] =
    useState<OperatorSettingsModule | null>(() =>
      settingsModule ? null : createDefaultModule()
    );
  const mod = settingsModule ?? internalModule!;
  const disposedOnUnmountRef = useRef(false);

  useEffect(() => {
    if (!settingsModule && disposedOnUnmountRef.current) {
      disposedOnUnmountRef.current = false;
      setInternalModule(createDefaultModule());
      return;
    }
    void mod.load();
    return () => {
      if (!settingsModule) {
        disposedOnUnmountRef.current = true;
        mod.dispose();
      }
    };
  }, [createDefaultModule, mod, settingsModule]);

  const { settings, loading, saving, uploadingLogo, error, logoError } =
    useSyncExternalStore(mod.subscribe, mod.getSnapshot, mod.getSnapshot);

  const handleBillingStatusLoaded = useCallback(
    (status: string) => {
      const currentStatus = adminAuth.getSnapshot().user?.subscriptionStatus;
      if (currentStatus && currentStatus !== status) {
        void adminAuth.refreshProfile();
      }
    },
    [adminAuth]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.025em] text-admin-text leading-tight">
          Settings
        </h1>
        <p className="text-[13px] text-admin-text-muted mt-1">
          Operator branding, captive portal, and payment gateway settings.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pt-2">
        <nav className="lg:col-span-3 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
          {SECTION_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-control text-[13px] font-medium whitespace-nowrap transition-colors border-l-2 ${
                  isActive
                    ? "bg-admin-surface text-admin-text border-l-admin-accent"
                    : "border-l-transparent text-admin-text-muted hover:text-admin-text hover:bg-admin-surface/60"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.name}
              </button>
            );
          })}
        </nav>

        <div className="lg:col-span-9">
          {active === "general" && (
            <SettingsGeneralTab
              settings={settings}
              loading={loading}
              saving={saving}
              uploadingLogo={uploadingLogo}
              error={error}
              logoError={logoError}
              onRetryLoad={() => void mod.load()}
              onSave={async (payload) => {
                const updated = await mod.updateSettings(payload);
                if (updated) {
                  void adminAuth.refreshProfile();
                }
              }}
              onUploadLogo={async (file) => {
                await mod.uploadLogoFile(file);
              }}
            />
          )}

          {active === "payment-gateway" && (
            <SettingsGatewayTab endpoints={resolvedEndpoints} />
          )}

          {active === "billing" && (
            <SettingsBillingTab
              endpoints={resolvedEndpoints}
              onBillingStatusLoaded={handleBillingStatusLoaded}
            />
          )}

          {active === "router" && <SettingsRoutersTab />}
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
