import { isHttpError } from "../http";
import type {
  Plan,
  PortalBranding,
  PublicRouter,
  TrialStatus,
} from "../../types";
import type {
  ActiveSession,
  CaptivePortalClock,
  CaptivePortalModule,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalQuery,
  CaptivePortalSnapshot,
  CaptivePortalStorage,
  CaptivePortalTransport,
  ConnectResult,
  PortalTab,
  TrialCountdownState,
} from "./types";

export interface CaptivePortalModuleDeps {
  transport: CaptivePortalTransport;
  navigation: CaptivePortalNavigation;
  clock: CaptivePortalClock;
  notifier: CaptivePortalNotifier;
  storage?: CaptivePortalStorage;
}

const DEFAULT_TRIAL_DURATION_MINUTES = 10;
const TRIAL_WARNING_THRESHOLD_SECONDS = 120;
const COUNTDOWN_INTERVAL_MS = 1000;
const POLL_INTERVAL_MS = 10_000;
const MAX_POLL_ATTEMPTS = 30;

const EMPTY_TRIAL_COUNTDOWN: TrialCountdownState = {
  display: "",
  remainingSeconds: 0,
  isExpired: false,
  isWarning: false,
};

function computeRemainingSeconds(endTime: string, nowMs: number): number {
  const endMs = new Date(endTime).getTime();
  if (Number.isNaN(endMs)) {
    return 0;
  }
  return Math.max(0, Math.floor((endMs - nowMs) / 1000));
}

function formatCountdownDisplay(remainingSeconds: number): string {
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function buildCountdownState(remainingSeconds: number): TrialCountdownState {
  return {
    display: formatCountdownDisplay(remainingSeconds),
    remainingSeconds,
    isExpired: remainingSeconds === 0,
    isWarning:
      remainingSeconds > 0 &&
      remainingSeconds <= TRIAL_WARNING_THRESHOLD_SECONDS,
  };
}

function formatTrialPlanName(durationMinutes: number): string {
  return `${durationMinutes}-Minute Free Trial`;
}

const INITIAL_SNAPSHOT: CaptivePortalSnapshot = {
  branding: null,
  portalNotFound: false,
  routers: [],
  plans: [],
  displayedPlans: [],
  selectedRouter: null,
  selectedPlan: null,
  isChangingLocation: false,
  unrecognizedRouterParam: null,
  loadingData: true,
  session: null,
  checkout: { phase: "idle" },
  trialStatus: null,
  trialCountdown: EMPTY_TRIAL_COUNTDOWN,
  trialLoading: false,
  trialExpiredBanner: false,
  guestContact: {
    isOpen: false,
    phone: "",
    email: "",
    errors: {},
    pendingPlan: null,
  },
  activeTab: "buy",
  voucherCode: "",
  voucherSubmitting: false,
  voucherError: null,
};

function deriveRoutersFromPlans(plans: Plan[]): PublicRouter[] {
  const map = new Map<string, PublicRouter>();
  for (const plan of plans) {
    if (plan.router) {
      map.set(plan.router.id, {
        id: plan.router.id,
        name: plan.router.name,
        location: plan.router.location,
      });
    }
  }
  return Array.from(map.values());
}

function planMatchesRouter(plan: Plan, routerId: string): boolean {
  return plan.routerId === routerId || plan.router?.id === routerId;
}

function filterPlansForRouter(
  plans: Plan[],
  router: PublicRouter | null
): Plan[] {
  if (!router) {
    return [];
  }
  return plans.filter((p) => planMatchesRouter(p, router.id));
}

function findMatchingRouter(
  routers: PublicRouter[],
  rawParam: string
): PublicRouter | null {
  const normalized = rawParam.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return (
    routers.find(
      (r) =>
        r.id.toLowerCase() === normalized ||
        r.name.toLowerCase() === normalized ||
        r.location.toLowerCase() === normalized
    ) ?? null
  );
}

function readOptionalParam(raw: string | null | undefined): string | null {
  if (!raw || raw.trim() === "") {
    return null;
  }
  return raw.trim();
}

function readSlugParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.slug);
}

function readRouterParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.routerId) ?? readOptionalParam(query.router);
}

function readMacParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.mac) ?? readOptionalParam(query.macAddress);
}

function readIpParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.ip) ?? readOptionalParam(query.ipAddress);
}

function readPaymentCancelledParam(query: CaptivePortalQuery): string | null {
  return (
    readOptionalParam(query.paymentCancelled) ??
    readOptionalParam(query.cancelled)
  );
}

function readVoucherParam(query: CaptivePortalQuery): string | null {
  return readOptionalParam(query.voucher) ?? readOptionalParam(query.code);
}

export function createCaptivePortalModule(
  deps: CaptivePortalModuleDeps
): CaptivePortalModule {
  let snapshot: CaptivePortalSnapshot = INITIAL_SNAPSHOT;
  const listeners = new Set<() => void>();
  let disposed = false;
  let catalogLoaded = false;
  let loadPromise: Promise<void> | null = null;
  let latestQuery: CaptivePortalQuery = {};
  let lastMatchedRouterParam: string | null | undefined = undefined;
  let lastBootstrapKey: string | null = null;
  let lastHydratedMac: string | null = null;
  let lastResumedKey: string | null = null;
  let trialHydrationGeneration = 0;
  let cancelCountdownTimer: (() => void) | null = null;
  let trialExpiryFired = false;
  let pollGeneration = 0;
  let cancelPollTimer: (() => void) | null = null;
  let lastHandledRedirectKey: string | null = null;
  let lastPrefilledVoucherParam: string | null = null;
  const guestContactEdited = { phone: false, email: false };

  function readValidPersistedVoucherSession(routerId?: string) {
    const persisted = deps.storage?.readVoucherSession();
    if (!persisted) {
      return null;
    }
    const endMs = new Date(persisted.endTime).getTime();
    if (Number.isNaN(endMs) || endMs <= deps.clock.now()) {
      deps.storage?.clearVoucherSession();
      return null;
    }
    if (routerId && persisted.routerId !== routerId) {
      return null;
    }
    return persisted;
  }

  function commit(patch: Partial<CaptivePortalSnapshot>) {
    if (disposed) {
      return;
    }
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) {
      listener();
    }
  }

  function stopCountdownTimer() {
    if (cancelCountdownTimer) {
      cancelCountdownTimer();
      cancelCountdownTimer = null;
    }
  }

  function stopPollTimer() {
    if (cancelPollTimer) {
      cancelPollTimer();
      cancelPollTimer = null;
    }
  }

  function cancelFulfillmentPolling() {
    pollGeneration += 1;
    stopPollTimer();
  }

  function isPaidSessionActive(): boolean {
    return snapshot.session?.kind === "paid";
  }

  function handleTrialExpiry() {
    if (disposed || trialExpiryFired) {
      return;
    }
    trialExpiryFired = true;
    stopCountdownTimer();
    const isPaid = snapshot.session?.kind === "paid";
    commit({
      trialCountdown: buildCountdownState(0),
      session: snapshot.session?.kind === "trial" ? null : snapshot.session,
      trialExpiredBanner: isPaid ? snapshot.trialExpiredBanner : true,
    });
  }

  function resolveEffectiveContact(): { phone: string; email: string } {
    const phone =
      snapshot.guestContact.phone.trim() ||
      (!guestContactEdited.phone
        ? readOptionalParam(latestQuery.phone)
        : null) ||
      "";
    const email =
      snapshot.guestContact.email.trim() ||
      (!guestContactEdited.email
        ? readOptionalParam(latestQuery.email)
        : null) ||
      "";
    return { phone, email };
  }

  function activateTrialSession(
    trialStatus: TrialStatus,
    planName: string,
    endTime: string,
    options: { showActivationModal: boolean }
  ) {
    stopCountdownTimer();
    trialExpiryFired = false;
    const remaining = computeRemainingSeconds(endTime, deps.clock.now());
    if (remaining === 0) {
      trialExpiryFired = true;
      commit({
        session: null,
        trialStatus,
        trialCountdown: buildCountdownState(0),
        trialExpiredBanner: true,
        trialLoading: false,
        ...(options.showActivationModal
          ? { checkout: { phase: "completed" as const } }
          : {}),
      });
      return;
    }

    const trialSession: ActiveSession = {
      kind: "trial",
      status: "ACTIVE",
      planName,
      endTime,
    };
    commit({
      session: trialSession,
      trialStatus,
      trialCountdown: buildCountdownState(remaining),
      trialExpiredBanner: false,
      trialLoading: false,
      ...(options.showActivationModal
        ? { checkout: { phase: "completed" as const } }
        : {}),
    });

    cancelCountdownTimer = deps.clock.setInterval(() => {
      if (disposed || snapshot.session?.kind === "paid") {
        stopCountdownTimer();
        return;
      }
      const nextRemaining = computeRemainingSeconds(endTime, deps.clock.now());
      if (nextRemaining === 0) {
        handleTrialExpiry();
        return;
      }
      commit({ trialCountdown: buildCountdownState(nextRemaining) });
    }, COUNTDOWN_INTERVAL_MS);
  }

  function applyRouterMatch(
    routers: PublicRouter[],
    plans: Plan[],
    rawParam: string | null
  ) {
    lastMatchedRouterParam = rawParam;
    if (rawParam) {
      const match = findMatchingRouter(routers, rawParam);
      if (match) {
        const nextSelectedPlan =
          snapshot.selectedPlan &&
          planMatchesRouter(snapshot.selectedPlan, match.id)
            ? snapshot.selectedPlan
            : null;
        commit({
          routers,
          plans,
          selectedRouter: match,
          displayedPlans: filterPlansForRouter(plans, match),
          selectedPlan: nextSelectedPlan,
          unrecognizedRouterParam: null,
          isChangingLocation: false,
          loadingData: false,
        });
        return;
      }
      commit({
        routers,
        plans,
        selectedRouter: null,
        displayedPlans: [],
        selectedPlan: null,
        unrecognizedRouterParam: rawParam,
        isChangingLocation: true,
        loadingData: false,
      });
      return;
    }

    commit({
      routers,
      plans,
      selectedRouter: null,
      displayedPlans: [],
      selectedPlan: null,
      unrecognizedRouterParam: null,
      isChangingLocation: true,
      loadingData: false,
    });
  }

  async function ensureCatalogLoaded() {
    const slug = readSlugParam(latestQuery);
    const routerParam = readRouterParam(latestQuery);
    const bootstrapKey = slug
      ? `slug:${slug.toLowerCase()}`
      : routerParam && deps.transport.getPortalBootstrap
        ? `router:${routerParam}`
        : "default";

    if (catalogLoaded && lastBootstrapKey === bootstrapKey) {
      return;
    }
    if (loadPromise && lastBootstrapKey === bootstrapKey) {
      await loadPromise;
      return;
    }

    lastBootstrapKey = bootstrapKey;
    catalogLoaded = false;
    commit({ loadingData: true, portalNotFound: false });

    loadPromise = (async () => {
      try {
        let loadedRouters: PublicRouter[] = [];
        let loadedPlans: Plan[] = [];
        let loadedBranding: PortalBranding | null = null;

        if (deps.transport.getPortalBootstrap && (slug || routerParam)) {
          const bootstrap = await deps.transport.getPortalBootstrap({
            slug: slug ?? undefined,
            routerId: !slug ? (routerParam ?? undefined) : undefined,
          });
          if (disposed) {
            return;
          }
          loadedBranding = bootstrap.operator;
          loadedPlans = bootstrap.plans;
          loadedRouters =
            bootstrap.routers.length > 0
              ? bootstrap.routers
              : deriveRoutersFromPlans(loadedPlans);
        } else {
          const [rawRouters, plans] = await Promise.all([
            deps.transport.getRouters(),
            deps.transport.getPlans(),
          ]);
          if (disposed) {
            return;
          }
          loadedPlans = plans;
          loadedRouters =
            rawRouters.length > 0 ? rawRouters : deriveRoutersFromPlans(plans);
        }

        catalogLoaded = true;
        commit({ branding: loadedBranding, portalNotFound: false });
        const effectiveRouterParam =
          routerParam ??
          (slug && loadedRouters.length === 1 ? loadedRouters[0].id : null);
        applyRouterMatch(loadedRouters, loadedPlans, effectiveRouterParam);
      } catch (error) {
        loadPromise = null;
        if (disposed) {
          return;
        }
        if (isHttpError(error) && error.status === 404) {
          commit({
            branding: null,
            portalNotFound: true,
            routers: [],
            plans: [],
            displayedPlans: [],
            selectedRouter: null,
            selectedPlan: null,
            loadingData: false,
          });
          return;
        }
        commit({ loadingData: false });
        const message =
          error instanceof Error ? error.message : "Failed to load plans";
        deps.notifier({ level: "error", message });
      }
    })();

    await loadPromise;
  }

  async function tryResumeSession(
    macAddress: string,
    routerId: string,
    ipAddress?: string
  ): Promise<boolean> {
    if (!deps.transport.resumeSession) {
      return false;
    }
    try {
      const result = await deps.transport.resumeSession({
        macAddress,
        routerId,
        ipAddress,
      });
      if (disposed) {
        return false;
      }
      if (!result.active) {
        deps.storage?.clearVoucherSession();
        if (snapshot.session?.kind === "trial") {
          stopCountdownTimer();
          trialExpiryFired = false;
        }
        if (snapshot.session !== null) {
          commit({
            session: null,
            ...(snapshot.session.kind === "trial"
              ? { trialCountdown: EMPTY_TRIAL_COUNTDOWN }
              : {}),
          });
        }
        return false;
      }
      if (result.session.kind === "paid") {
        stopCountdownTimer();
        trialExpiryFired = false;
        const persistedVoucher = readValidPersistedVoucherSession(routerId);
        commit({
          session: {
            kind: "paid",
            status: "ACTIVE",
            planName: result.session.planName,
            endTime: result.session.endTime,
            ...(persistedVoucher
              ? { voucherCode: persistedVoucher.voucherCode }
              : {}),
          },
          trialStatus: null,
          trialCountdown: EMPTY_TRIAL_COUNTDOWN,
          trialExpiredBanner: false,
        });
        return true;
      }
      const durationMinutes =
        snapshot.branding?.freeTrialDurationMinutes ??
        DEFAULT_TRIAL_DURATION_MINUTES;
      activateTrialSession(
        {
          status: "ACTIVE",
          isEligible: false,
          inCooldown: false,
          durationMinutes,
          session: {
            id: result.session.id,
            startTime: result.session.startTime,
            endTime: result.session.endTime,
            routerId: result.session.routerId,
          },
        },
        result.session.planName,
        result.session.endTime,
        { showActivationModal: false }
      );
      return true;
    } catch {
      return false;
    }
  }

  async function hydrateTrialStatus(macAddress: string, routerId?: string) {
    const generation = ++trialHydrationGeneration;
    try {
      const status = await deps.transport.getTrialStatus(macAddress, routerId);
      if (disposed || generation !== trialHydrationGeneration) {
        return;
      }
      if (snapshot.session?.kind === "paid") {
        return;
      }
      if (
        status.status === "ACTIVE" &&
        status.session &&
        (!routerId ||
          !status.session.routerId ||
          status.session.routerId === routerId)
      ) {
        const durationMinutes =
          snapshot.branding?.freeTrialDurationMinutes ??
          status.durationMinutes ??
          DEFAULT_TRIAL_DURATION_MINUTES;
        activateTrialSession(
          status,
          formatTrialPlanName(durationMinutes),
          status.session.endTime,
          { showActivationModal: false }
        );
        return;
      }
      stopCountdownTimer();
      trialExpiryFired = false;
      if (status.status === "COOLDOWN") {
        commit({
          trialStatus: status,
          trialCountdown: EMPTY_TRIAL_COUNTDOWN,
          session: snapshot.session?.kind === "trial" ? null : snapshot.session,
          trialExpiredBanner: !status.session,
        });
        return;
      }
      commit({
        trialStatus: status,
        trialCountdown: EMPTY_TRIAL_COUNTDOWN,
        session: snapshot.session?.kind === "trial" ? null : snapshot.session,
        trialExpiredBanner: false,
      });
    } catch {
      return;
    }
  }

  async function startFulfillmentPolling(
    reference: string,
    plan?: Plan,
    contact?: { phone?: string; email?: string }
  ) {
    cancelFulfillmentPolling();
    const opGeneration = pollGeneration;
    commit({
      checkout: { phase: "verifying", reference, plan },
    });

    const scheduleNextPoll = (attempt: number): boolean => {
      if (attempt >= MAX_POLL_ATTEMPTS) {
        stopPollTimer();
        return false;
      }
      cancelPollTimer = deps.clock.setTimeout(() => {
        void runAttempt(attempt + 1);
      }, POLL_INTERVAL_MS);
      return true;
    };

    const runAttempt = async (attempt: number): Promise<void> => {
      if (disposed || opGeneration !== pollGeneration) {
        return;
      }
      try {
        const statusResult = await deps.transport.getPaymentStatus(
          reference,
          contact
        );
        if (disposed || opGeneration !== pollGeneration) {
          return;
        }

        if (statusResult.status === "COMPLETED") {
          stopPollTimer();
          deps.notifier({ level: "success", message: "Payment confirmed!" });

          const resolvedPlan = plan || statusResult.plan;
          const fallbackEndTime = new Date(
            deps.clock.now() + (resolvedPlan?.duration ?? 1) * 3_600_000
          ).toISOString();
          let finalPlanName = resolvedPlan?.name || "WiFi Plan";
          let finalEndTime = fallbackEndTime;

          if (statusResult.sessionToken) {
            try {
              const connectIp = readIpParam(latestQuery) ?? undefined;
              const connectMac = readMacParam(latestQuery) ?? undefined;
              const connectResult = await deps.transport.connect(
                statusResult.sessionToken,
                connectIp || connectMac
                  ? { ipAddress: connectIp, macAddress: connectMac }
                  : undefined
              );
              if (disposed || opGeneration !== pollGeneration) {
                return;
              }
              finalPlanName = connectResult.planName || finalPlanName;
              finalEndTime = connectResult.endTime || finalEndTime;
              deps.notifier({
                level: "success",
                message: "Connected to internet successfully!",
              });
            } catch {
              finalPlanName = resolvedPlan?.name || "WiFi Plan";
            }
          }

          stopCountdownTimer();
          trialExpiryFired = false;
          commit({
            session: {
              kind: "paid",
              status: "ACTIVE",
              planName: finalPlanName,
              endTime: finalEndTime,
            },
            trialStatus: null,
            trialCountdown: EMPTY_TRIAL_COUNTDOWN,
            trialExpiredBanner: false,
            checkout: { phase: "completed", plan: resolvedPlan },
          });
          return;
        }

        if (statusResult.status === "FAILED") {
          stopPollTimer();
          commit({
            checkout: {
              phase: "failed",
              message: "Payment failed. Please try again.",
            },
          });
          deps.notifier({
            level: "error",
            message: "Payment failed. Please try again.",
          });
          return;
        }

        if (statusResult.status === "CANCELLED") {
          stopPollTimer();
          commit({ checkout: { phase: "cancelled" } });
          deps.notifier({
            level: "error",
            message: "Payment cancelled — try again",
          });
          return;
        }

        if (!scheduleNextPoll(attempt)) {
          commit({ checkout: { phase: "timeout" } });
          deps.notifier({
            level: "error",
            message: "Payment verification timed out. Please contact support.",
          });
        }
      } catch {
        if (disposed || opGeneration !== pollGeneration) {
          return;
        }
        if (!scheduleNextPoll(attempt)) {
          commit({
            checkout: {
              phase: "failed",
              message: "Unable to verify payment status",
            },
          });
          deps.notifier({
            level: "error",
            message: "Unable to verify payment status",
          });
        }
      }
    };

    await runAttempt(1);
  }

  async function initiatePaymentForPlan(
    plan: Plan,
    contact: { phone: string; email: string }
  ) {
    if (
      snapshot.branding?.serviceUnavailable ||
      snapshot.branding?.subscriptionStatus === "SOFT_LOCKED" ||
      snapshot.branding?.subscriptionStatus === "SUSPENDED"
    ) {
      commit({
        checkout: {
          phase: "failed",
          message: "Service temporarily unavailable",
        },
      });
      deps.notifier({
        level: "error",
        message: "Service temporarily unavailable",
      });
      return;
    }
    cancelFulfillmentPolling();
    const opGeneration = pollGeneration;
    const macAddress = readMacParam(latestQuery) ?? undefined;

    commit({
      selectedPlan: plan,
      checkout: { phase: "initiating", plan },
    });

    try {
      const outcome = await deps.transport.initiatePayment({
        planId: plan.id,
        amount: plan.price,
        macAddress,
        phone: contact.phone,
        email: contact.email,
      });
      if (disposed || opGeneration !== pollGeneration) {
        return;
      }
      if (outcome.kind === "redirect") {
        commit({
          checkout: {
            phase: "redirecting",
            plan,
            reference: outcome.reference,
          },
        });
        deps.navigation.redirectTo(outcome.authorizationUrl);
        return;
      }
      await startFulfillmentPolling(outcome.reference, plan, contact);
    } catch (error) {
      if (disposed || opGeneration !== pollGeneration) {
        return;
      }
      commit({ checkout: { phase: "idle" } });
      const message =
        error instanceof Error ? error.message : "Payment initiation failed";
      deps.notifier({ level: "error", message });
    }
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async syncQuery(query) {
      if (disposed) {
        return;
      }
      latestQuery = query;
      const nextRouterParam = readRouterParam(query);
      const nextMac = readMacParam(query);
      const urlPhone = readOptionalParam(query.phone);
      const urlEmail = readOptionalParam(query.email);
      const urlVoucher = readVoucherParam(query);

      if (urlVoucher && urlVoucher !== lastPrefilledVoucherParam) {
        lastPrefilledVoucherParam = urlVoucher;
        commit({
          activeTab: "voucher",
          voucherCode: urlVoucher.toUpperCase(),
          voucherError: null,
        });
      }
      const prefilledPhone =
        !guestContactEdited.phone && urlPhone
          ? urlPhone
          : snapshot.guestContact.phone;
      const prefilledEmail =
        !guestContactEdited.email && urlEmail
          ? urlEmail
          : snapshot.guestContact.email;

      if (
        prefilledPhone !== snapshot.guestContact.phone ||
        prefilledEmail !== snapshot.guestContact.email
      ) {
        commit({
          guestContact: {
            ...snapshot.guestContact,
            phone: prefilledPhone,
            email: prefilledEmail,
          },
        });
      }

      const nextSlug = readSlugParam(query);
      const nextBootstrapKey = nextSlug
        ? `slug:${nextSlug.toLowerCase()}`
        : nextRouterParam && deps.transport.getPortalBootstrap
          ? `router:${nextRouterParam}`
          : "default";

      if (
        !catalogLoaded ||
        (nextSlug && nextBootstrapKey !== lastBootstrapKey)
      ) {
        await ensureCatalogLoaded();
      } else if (nextRouterParam !== lastMatchedRouterParam) {
        applyRouterMatch(snapshot.routers, snapshot.plans, nextRouterParam);
      }

      if (disposed) {
        return;
      }

      const activeRouterId =
        snapshot.selectedRouter?.id ?? nextRouterParam ?? undefined;
      let resumedActiveSession = false;

      if (nextMac && activeRouterId) {
        const nextResumeKey = `${nextMac}|${activeRouterId}`;
        if (nextResumeKey !== lastResumedKey) {
          lastResumedKey = nextResumeKey;
          resumedActiveSession = await tryResumeSession(
            nextMac,
            activeRouterId,
            readIpParam(query) ?? undefined
          );
        }
      } else {
        lastResumedKey = null;
      }

      if (disposed) {
        return;
      }

      if (!snapshot.session) {
        const persistedVoucher =
          readValidPersistedVoucherSession(activeRouterId);
        if (persistedVoucher) {
          commit({
            session: {
              kind: "paid",
              status: "ACTIVE",
              planName: persistedVoucher.planName,
              endTime: persistedVoucher.endTime,
              voucherCode: persistedVoucher.voucherCode,
            },
            trialStatus: null,
            trialCountdown: EMPTY_TRIAL_COUNTDOWN,
            trialExpiredBanner: false,
          });
        }
      }

      if (nextMac !== lastHydratedMac) {
        lastHydratedMac = nextMac;
        if (nextMac && !resumedActiveSession) {
          await hydrateTrialStatus(nextMac, activeRouterId);
        }
      }

      if (disposed) {
        return;
      }

      const checkoutId = readOptionalParam(query.checkoutId);
      const paymentCancelled = readPaymentCancelledParam(query);

      if (checkoutId) {
        const key = `checkout:${checkoutId}`;
        if (lastHandledRedirectKey !== key) {
          lastHandledRedirectKey = key;
          const contact = resolveEffectiveContact();
          await startFulfillmentPolling(
            checkoutId,
            snapshot.selectedPlan ?? undefined,
            {
              phone: contact.phone || undefined,
              email: contact.email || undefined,
            }
          );
        }
      } else if (paymentCancelled) {
        const key = `cancelled:${paymentCancelled}`;
        if (lastHandledRedirectKey !== key) {
          lastHandledRedirectKey = key;
          cancelFulfillmentPolling();
          commit({ checkout: { phase: "cancelled" } });
          deps.notifier({
            level: "error",
            message: "Payment cancelled — try again",
          });
        }
      }
    },

    selectRouter(routerId) {
      if (disposed) {
        return;
      }
      const chosen = snapshot.routers.find((r) => r.id === routerId);
      if (!chosen) {
        return;
      }
      const routerChanged = chosen.id !== snapshot.selectedRouter?.id;
      if (routerChanged) {
        stopCountdownTimer();
        trialExpiryFired = false;
        lastHydratedMac = null;
      }
      lastMatchedRouterParam = chosen.id;
      const nextSelectedPlan =
        snapshot.selectedPlan &&
        planMatchesRouter(snapshot.selectedPlan, chosen.id)
          ? snapshot.selectedPlan
          : null;
      commit({
        selectedRouter: chosen,
        displayedPlans: filterPlansForRouter(snapshot.plans, chosen),
        selectedPlan: nextSelectedPlan,
        unrecognizedRouterParam: null,
        isChangingLocation: false,
        ...(routerChanged
          ? {
              session: null,
              trialStatus: null,
              trialCountdown: EMPTY_TRIAL_COUNTDOWN,
              trialExpiredBanner: false,
            }
          : {}),
      });
      deps.navigation.setRouterId(chosen.id);
    },

    setChangingLocation(open) {
      if (disposed || snapshot.isChangingLocation === open) {
        return;
      }
      commit({ isChangingLocation: open });
    },

    selectPlan(plan) {
      if (disposed || snapshot.selectedPlan === plan) {
        return;
      }
      commit({ selectedPlan: plan });
    },

    async pay(plan) {
      if (disposed) {
        return;
      }
      const contact = resolveEffectiveContact();

      if (!contact.phone || !contact.email) {
        commit({
          selectedPlan: plan,
          guestContact: {
            isOpen: true,
            phone: contact.phone,
            email: contact.email,
            errors: {},
            pendingPlan: plan,
          },
        });
        return;
      }

      await initiatePaymentForPlan(plan, contact);
    },

    setGuestContact(patch) {
      if (disposed) {
        return;
      }
      if (patch.phone !== undefined) {
        guestContactEdited.phone = true;
      }
      if (patch.email !== undefined) {
        guestContactEdited.email = true;
      }
      const nextPhone = patch.phone ?? snapshot.guestContact.phone;
      const nextEmail = patch.email ?? snapshot.guestContact.email;
      const nextErrors = {
        ...snapshot.guestContact.errors,
        ...(patch.phone !== undefined ? { phone: undefined } : {}),
        ...(patch.email !== undefined ? { email: undefined } : {}),
      };
      commit({
        guestContact: {
          ...snapshot.guestContact,
          phone: nextPhone,
          email: nextEmail,
          errors: nextErrors,
        },
      });
    },

    async submitGuestContact() {
      if (disposed) {
        return;
      }
      const phone = snapshot.guestContact.phone.trim();
      const email = snapshot.guestContact.email.trim();
      const errors: { phone?: string; email?: string } = {};
      if (!phone) {
        errors.phone = "Phone number is required";
      }
      if (!email) {
        errors.email = "Email address is required";
      }
      if (errors.phone || errors.email) {
        commit({
          guestContact: {
            ...snapshot.guestContact,
            errors,
          },
        });
        return;
      }

      const pendingPlan = snapshot.guestContact.pendingPlan;
      commit({
        guestContact: {
          ...snapshot.guestContact,
          isOpen: false,
          errors: {},
          pendingPlan: null,
        },
      });

      if (pendingPlan) {
        await initiatePaymentForPlan(pendingPlan, { phone, email });
      }
    },

    dismissGuestContact() {
      if (
        disposed ||
        (!snapshot.guestContact.isOpen &&
          snapshot.guestContact.pendingPlan === null)
      ) {
        return;
      }
      commit({
        guestContact: {
          ...snapshot.guestContact,
          isOpen: false,
          errors: {},
          pendingPlan: null,
        },
      });
    },

    async startTrial() {
      if (disposed) {
        return;
      }
      if (!snapshot.selectedRouter) {
        deps.notifier({
          level: "error",
          message: "Please select your hotspot location first",
        });
        return;
      }
      const macAddress = readMacParam(latestQuery);
      if (!macAddress) {
        deps.notifier({
          level: "error",
          message: "Device MAC address not detected from hotspot redirect",
        });
        return;
      }
      if (snapshot.trialLoading) {
        return;
      }

      const ipAddress = readIpParam(latestQuery) ?? undefined;
      commit({ trialLoading: true });

      try {
        const outcome = await deps.transport.startTrial({
          routerId: snapshot.selectedRouter.id,
          macAddress,
          ipAddress,
        });
        if (disposed || isPaidSessionActive()) {
          if (!disposed && snapshot.trialLoading) {
            commit({ trialLoading: false });
          }
          return;
        }

        if (outcome.kind === "cooldown") {
          stopCountdownTimer();
          trialExpiryFired = false;
          const cooldownStatus: TrialStatus = {
            status: "COOLDOWN",
            isEligible: false,
            inCooldown: true,
            remainingHours: outcome.remainingHours,
            remainingMinutes: outcome.remainingMinutes,
            remainingSeconds: outcome.remainingSeconds,
            cooldownEndsAt: outcome.cooldownEndsAt,
          };
          commit({
            trialStatus: cooldownStatus,
            trialCountdown: EMPTY_TRIAL_COUNTDOWN,
            trialLoading: false,
          });
          const fallbackCooldownMsg = `Free trial in cooldown. Next trial available in ${outcome.remainingHours ?? 0}h ${outcome.remainingMinutes ?? 0}m.`;
          deps.notifier({
            level: "error",
            message: outcome.message || fallbackCooldownMsg,
          });
          return;
        }

        let connectResult: ConnectResult | null = null;
        try {
          connectResult = await deps.transport.connect(
            outcome.session.sessionToken,
            ipAddress || macAddress ? { ipAddress, macAddress } : undefined
          );
        } catch {
          connectResult = null;
        }
        if (disposed || isPaidSessionActive()) {
          if (!disposed && snapshot.trialLoading) {
            commit({ trialLoading: false });
          }
          return;
        }

        cancelFulfillmentPolling();
        const durationMinutes =
          snapshot.branding?.freeTrialDurationMinutes ??
          outcome.session.durationMinutes ??
          DEFAULT_TRIAL_DURATION_MINUTES;
        const planName =
          connectResult?.planName || formatTrialPlanName(durationMinutes);
        const endTime = connectResult?.endTime || outcome.session.endTime;
        activateTrialSession(
          {
            status: "ACTIVE",
            isEligible: false,
            inCooldown: false,
            durationMinutes,
            session: outcome.session,
          },
          planName,
          endTime,
          { showActivationModal: true }
        );
        deps.notifier({
          level: "success",
          message: `${durationMinutes}-minute free trial activated!`,
        });
      } catch (error) {
        if (disposed) {
          return;
        }
        commit({ trialLoading: false });
        if (isPaidSessionActive()) {
          return;
        }
        const message =
          error instanceof Error ? error.message : "Failed to activate trial";
        deps.notifier({ level: "error", message });
      }
    },

    dismissPayment() {
      if (disposed) {
        return;
      }
      cancelFulfillmentPolling();
      if (snapshot.checkout.phase === "idle") {
        return;
      }
      commit({ checkout: { phase: "idle" } });
    },

    setActiveTab(tab: PortalTab) {
      if (disposed || snapshot.activeTab === tab) {
        return;
      }
      commit({ activeTab: tab, voucherError: null });
    },

    setVoucherCode(code: string) {
      if (disposed) {
        return;
      }
      commit({ voucherCode: code, voucherError: null });
    },

    async redeemVoucher() {
      if (disposed || snapshot.voucherSubmitting) {
        return;
      }
      const normalizedCode = snapshot.voucherCode.trim().toUpperCase();
      if (!normalizedCode) {
        commit({ voucherError: "Enter your voucher code to connect" });
        return;
      }
      if (!snapshot.selectedRouter) {
        commit({ voucherError: "Please select your hotspot location first" });
        return;
      }
      if (!deps.transport.redeemVoucher) {
        commit({ voucherError: "Voucher redemption is unavailable" });
        return;
      }

      commit({ voucherSubmitting: true, voucherError: null });
      const routerId = snapshot.selectedRouter.id;
      const macAddress = readMacParam(latestQuery) ?? undefined;
      const ipAddress = readIpParam(latestQuery) ?? undefined;
      const slug = readSlugParam(latestQuery) ?? undefined;

      try {
        const result = await deps.transport.redeemVoucher({
          code: normalizedCode,
          routerId,
          macAddress,
          ipAddress,
          slug,
        });
        if (disposed) {
          return;
        }
        stopCountdownTimer();
        trialExpiryFired = false;
        const resolvedEndTime =
          result.endTime ||
          new Date(
            deps.clock.now() + result.plan.duration * 3_600_000
          ).toISOString();

        deps.storage?.writeVoucherSession({
          voucherCode: result.voucherCode,
          planName: result.plan.name,
          endTime: resolvedEndTime,
          routerId,
        });

        commit({
          session: {
            kind: "paid",
            status: "ACTIVE",
            planName: result.plan.name,
            endTime: resolvedEndTime,
            voucherCode: result.voucherCode,
            transferred: result.transferred,
          },
          trialStatus: null,
          trialCountdown: EMPTY_TRIAL_COUNTDOWN,
          trialExpiredBanner: false,
          voucherSubmitting: false,
          voucherError: null,
        });
        deps.notifier({
          level: "success",
          message: result.transferred
            ? "Voucher transferred to this device — previous device disconnected"
            : "Connected with voucher!",
        });
      } catch (error) {
        if (disposed) {
          return;
        }
        const message =
          error instanceof Error ? error.message : "Failed to redeem voucher";
        commit({ voucherSubmitting: false, voucherError: message });
        deps.notifier({ level: "error", message });
      }
    },

    dismissVoucherSession() {
      if (disposed) {
        return;
      }
      deps.storage?.clearVoucherSession();
      if (snapshot.session?.voucherCode) {
        commit({ session: null });
      }
    },

    dispose() {
      disposed = true;
      stopCountdownTimer();
      cancelFulfillmentPolling();
      listeners.clear();
    },
  };
}
