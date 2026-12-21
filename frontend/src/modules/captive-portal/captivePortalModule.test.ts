import { describe, expect, it } from "vitest";
import { HttpError } from "../http";
import { createCaptivePortalModule } from "./captivePortalModule";
import type {
  CaptivePortalClock,
  CaptivePortalNavigation,
  CaptivePortalNotifier,
  CaptivePortalTransport,
  ConnectResult,
  NormalizedPaymentStatus,
  PaymentInitiateOutcome,
  PortalNotice,
  TrialStartOutcome,
} from "./types";
import type {
  PaymentRequest,
  Plan,
  PublicRouter,
  StartTrialRequest,
  TrialStatus,
} from "../../types";

const routerA: PublicRouter = {
  id: "router-1",
  name: "Westlands Hub #02",
  location: "Westlands Mall",
};

const routerB: PublicRouter = {
  id: "router-2",
  name: "Kilimani Center",
  location: "Kilimani",
};

const planA: Plan = {
  id: "plan-1",
  name: "1 Hour Pass",
  price: 50,
  duration: 1,
  speedLimit: "15 Mbps",
  dataLimit: "Unlimited",
  routerId: "router-1",
  router: routerA,
  isActive: true,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

const planB: Plan = {
  id: "plan-2",
  name: "24 Hours Unlimited",
  price: 150,
  duration: 24,
  speedLimit: "25 Mbps",
  dataLimit: "Unlimited",
  routerId: "router-2",
  router: routerB,
  isActive: true,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

function createFakeClock(initialNow = 1_700_000_000_000) {
  let currentTime = initialNow;
  let nextId = 1;
  const intervals = new Map<
    number,
    { callback: () => void; ms: number; nextRun: number }
  >();
  const timeouts = new Map<number, { callback: () => void; runAt: number }>();

  const clock: CaptivePortalClock = {
    now: () => currentTime,
    setTimeout(callback, ms) {
      const id = nextId++;
      timeouts.set(id, { callback, runAt: currentTime + ms });
      return () => {
        timeouts.delete(id);
      };
    },
    setInterval(callback, ms) {
      const id = nextId++;
      intervals.set(id, { callback, ms, nextRun: currentTime + ms });
      return () => {
        intervals.delete(id);
      };
    },
  };

  function advanceBy(ms: number) {
    const target = currentTime + ms;
    while (true) {
      let earliestTime = Infinity;
      let earliestType: "timeout" | "interval" | null = null;
      let earliestId = -1;

      for (const [id, entry] of timeouts.entries()) {
        if (entry.runAt <= target && entry.runAt < earliestTime) {
          earliestTime = entry.runAt;
          earliestType = "timeout";
          earliestId = id;
        }
      }

      for (const [id, entry] of intervals.entries()) {
        if (entry.nextRun <= target && entry.nextRun < earliestTime) {
          earliestTime = entry.nextRun;
          earliestType = "interval";
          earliestId = id;
        }
      }

      if (earliestType === null) {
        currentTime = target;
        break;
      }

      currentTime = earliestTime;
      if (earliestType === "timeout") {
        const entry = timeouts.get(earliestId);
        timeouts.delete(earliestId);
        entry?.callback();
      } else {
        const entry = intervals.get(earliestId);
        if (entry) {
          entry.nextRun += entry.ms;
          entry.callback();
        }
      }
    }
  }

  return {
    clock,
    advanceBy,
    activeIntervalCount: () => intervals.size,
    activeTimeoutCount: () => timeouts.size,
  };
}

function createHarness(overrides?: {
  routers?: PublicRouter[];
  plans?: Plan[];
  getRouters?: () => Promise<PublicRouter[]>;
  getPlans?: () => Promise<Plan[]>;
  getTrialStatus?: (macAddress: string) => Promise<TrialStatus>;
  startTrial?: (request: StartTrialRequest) => Promise<TrialStartOutcome>;
  initiatePayment?: (
    request: PaymentRequest
  ) => Promise<PaymentInitiateOutcome>;
  getPaymentStatus?: (
    reference: string,
    contact?: { phone?: string; email?: string }
  ) => Promise<NormalizedPaymentStatus>;
  connect?: (sessionToken: string) => Promise<ConnectResult>;
  initialNow?: number;
}) {
  let routerCalls = 0;
  let planCalls = 0;
  const trialStatusCalls: string[] = [];
  const startTrialCalls: StartTrialRequest[] = [];
  const initiatePaymentCalls: PaymentRequest[] = [];
  const paymentStatusCalls: Array<{
    reference: string;
    contact?: { phone?: string; email?: string };
  }> = [];
  const connectCalls: string[] = [];
  const routerSelections: string[] = [];
  const redirects: string[] = [];
  const notices: PortalNotice[] = [];
  const fakeClock = createFakeClock(overrides?.initialNow);

  const transport: CaptivePortalTransport = {
    async getRouters() {
      routerCalls += 1;
      if (overrides?.getRouters) {
        return overrides.getRouters();
      }
      return overrides?.routers ?? [routerA, routerB];
    },
    async getPlans() {
      planCalls += 1;
      if (overrides?.getPlans) {
        return overrides.getPlans();
      }
      return overrides?.plans ?? [planA, planB];
    },
    async getTrialStatus(macAddress) {
      trialStatusCalls.push(macAddress);
      if (overrides?.getTrialStatus) {
        return overrides.getTrialStatus(macAddress);
      }
      return { status: "ELIGIBLE", isEligible: true, inCooldown: false };
    },
    async startTrial(request) {
      startTrialCalls.push(request);
      if (overrides?.startTrial) {
        return overrides.startTrial(request);
      }
      return {
        kind: "started",
        session: {
          id: "trial-1",
          sessionToken: "tok-trial-1",
          startTime: new Date(fakeClock.clock.now()).toISOString(),
          endTime: new Date(fakeClock.clock.now() + 600_000).toISOString(),
          durationMinutes: 10,
        },
      };
    },
    async initiatePayment(request) {
      initiatePaymentCalls.push(request);
      if (overrides?.initiatePayment) {
        return overrides.initiatePayment(request);
      }
      return {
        kind: "redirect",
        reference: "chk_default_1",
        authorizationUrl: "https://checkout.bachs.io/chk_default_1",
      };
    },
    async getPaymentStatus(reference, contact) {
      paymentStatusCalls.push({ reference, contact });
      if (overrides?.getPaymentStatus) {
        return overrides.getPaymentStatus(reference, contact);
      }
      return {
        status: "COMPLETED",
        sessionToken: "tok-paid-default",
        plan: planA,
      };
    },
    async connect(sessionToken) {
      connectCalls.push(sessionToken);
      if (overrides?.connect) {
        return overrides.connect(sessionToken);
      }
      return {
        planName: "10-Minute Free Trial",
        endTime: new Date(fakeClock.clock.now() + 600_000).toISOString(),
      };
    },
  };

  const navigation: CaptivePortalNavigation = {
    setRouterId(routerId) {
      routerSelections.push(routerId);
    },
    redirectTo(url) {
      redirects.push(url);
    },
  };

  const notifier: CaptivePortalNotifier = (notice) => {
    notices.push(notice);
  };

  const portal = createCaptivePortalModule({
    transport,
    navigation,
    clock: fakeClock.clock,
    notifier,
  });

  return {
    portal,
    notices,
    routerSelections,
    redirects,
    trialStatusCalls,
    startTrialCalls,
    initiatePaymentCalls,
    paymentStatusCalls,
    connectCalls,
    fakeClock,
    getCallCounts: () => ({ routerCalls, planCalls }),
  };
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe("captivePortalModule", () => {
  it("loads routers and plans once and matches routerId or router case-insensitively by id, name, or location", async () => {
    const { portal, getCallCounts } = createHarness();

    await portal.syncQuery({ router: "WESTLANDS MALL" });

    const snap = portal.getSnapshot();
    expect(snap.loadingData).toBe(false);
    expect(snap.routers).toEqual([routerA, routerB]);
    expect(snap.selectedRouter).toEqual(routerA);
    expect(snap.displayedPlans).toEqual([planA]);
    expect(snap.isChangingLocation).toBe(false);
    expect(snap.unrecognizedRouterParam).toBeNull();

    await portal.syncQuery({ routerId: "KILIMANI CENTER" });
    expect(portal.getSnapshot().selectedRouter).toEqual(routerB);
    expect(portal.getSnapshot().displayedPlans).toEqual([planB]);

    await portal.syncQuery({ routerId: "ROUTER-1" });
    expect(portal.getSnapshot().selectedRouter).toEqual(routerA);
    expect(getCallCounts()).toEqual({ routerCalls: 1, planCalls: 1 });
  });

  it("derives unique PublicRouter entries from plans when getRouters returns empty", async () => {
    const secondPlanForA: Plan = {
      ...planA,
      id: "plan-1b",
      name: "3 Hours Pass",
      price: 90,
      duration: 3,
    };
    const { portal } = createHarness({
      routers: [],
      plans: [planA, secondPlanForA, planB],
    });

    await portal.syncQuery({ routerId: "router-1" });

    const snap = portal.getSnapshot();
    expect(snap.routers).toEqual([routerA, routerB]);
    expect(snap.selectedRouter).toEqual(routerA);
    expect(snap.displayedPlans).toEqual([planA, secondPlanForA]);
  });

  it("opens picker and surfaces trimmed unrecognizedRouterParam when router query does not match", async () => {
    const { portal } = createHarness();

    await portal.syncQuery({ router: "  unknown-hub  " });

    const snap = portal.getSnapshot();
    expect(snap.selectedRouter).toBeNull();
    expect(snap.displayedPlans).toEqual([]);
    expect(snap.isChangingLocation).toBe(true);
    expect(snap.unrecognizedRouterParam).toBe("unknown-hub");
  });

  it("opens picker with null unrecognizedRouterParam when router query is missing", async () => {
    const { portal } = createHarness();

    await portal.syncQuery({});

    const snap = portal.getSnapshot();
    expect(snap.selectedRouter).toBeNull();
    expect(snap.displayedPlans).toEqual([]);
    expect(snap.isChangingLocation).toBe(true);
    expect(snap.unrecognizedRouterParam).toBeNull();
  });

  it("updates selectedRouter, clears unrecognizedRouterParam, closes picker, and notifies navigation on selectRouter", async () => {
    const { portal, routerSelections } = createHarness();

    await portal.syncQuery({ router: "missing-hub" });
    expect(portal.getSnapshot().isChangingLocation).toBe(true);

    portal.selectRouter("router-2");

    const snap = portal.getSnapshot();
    expect(snap.selectedRouter).toEqual(routerB);
    expect(snap.displayedPlans).toEqual([planB]);
    expect(snap.unrecognizedRouterParam).toBeNull();
    expect(snap.isChangingLocation).toBe(false);
    expect(routerSelections).toEqual(["router-2"]);
  });

  it("maintains referential snapshot stability across no-op calls and emits only on state changes", async () => {
    const { portal } = createHarness();
    let notifications = 0;
    const unsubscribe = portal.subscribe(() => {
      notifications += 1;
    });

    await portal.syncQuery({ routerId: "router-1" });
    const snap1 = portal.getSnapshot();
    expect(portal.getSnapshot()).toBe(snap1);

    const countAfterLoad = notifications;
    await portal.syncQuery({ routerId: "router-1" });
    expect(portal.getSnapshot()).toBe(snap1);
    expect(notifications).toBe(countAfterLoad);

    portal.setChangingLocation(false);
    expect(portal.getSnapshot()).toBe(snap1);
    expect(notifications).toBe(countAfterLoad);

    portal.selectRouter("non-existent");
    expect(portal.getSnapshot()).toBe(snap1);
    expect(notifications).toBe(countAfterLoad);

    portal.selectPlan(null);
    expect(portal.getSnapshot()).toBe(snap1);
    expect(notifications).toBe(countAfterLoad);

    portal.setChangingLocation(true);
    const snap2 = portal.getSnapshot();
    expect(snap2).not.toBe(snap1);
    expect(snap2.isChangingLocation).toBe(true);

    portal.selectPlan(planA);
    const snap3 = portal.getSnapshot();
    expect(snap3.selectedPlan).toEqual(planA);

    unsubscribe();
    portal.selectPlan(null);
    expect(notifications).toBe(countAfterLoad + 2);
  });

  it("emits error notice and stops loading when transport throws", async () => {
    const { portal, notices } = createHarness({
      getPlans: async () => {
        throw new Error("Network unreachable");
      },
    });

    await portal.syncQuery({ routerId: "router-1" });

    expect(portal.getSnapshot().loadingData).toBe(false);
    expect(notices).toEqual([
      { level: "error", message: "Network unreachable" },
    ]);
  });

  it("stops updating state and notifying after dispose", async () => {
    const { portal } = createHarness();
    let notifications = 0;
    portal.subscribe(() => {
      notifications += 1;
    });

    await portal.syncQuery({ routerId: "router-1" });
    const beforeDispose = portal.getSnapshot();
    const countBefore = notifications;

    portal.dispose();
    portal.setChangingLocation(true);
    portal.selectPlan(planA);
    await portal.syncQuery({ routerId: "router-2" });

    expect(portal.getSnapshot()).toBe(beforeDispose);
    expect(notifications).toBe(countBefore);
  });

  it("hydrates trial status when mac changes in syncQuery and deduplicates repeated mac", async () => {
    const endTime = new Date(1_700_000_000_000 + 300_000).toISOString();
    const { portal, trialStatusCalls } = createHarness({
      getTrialStatus: async (mac) => {
        if (mac === "AA:BB:CC:DD:EE:01") {
          return {
            status: "ACTIVE",
            isEligible: false,
            inCooldown: false,
            session: {
              id: "t-1",
              sessionToken: "tok-1",
              startTime: new Date(1_700_000_000_000 - 300_000).toISOString(),
              endTime,
              routerId: "router-1",
            },
          };
        }
        if (mac === "AA:BB:CC:DD:EE:02") {
          return {
            status: "COOLDOWN",
            isEligible: false,
            inCooldown: true,
            remainingHours: 12,
            remainingMinutes: 15,
            remainingSeconds: 44100,
          };
        }
        return { status: "ELIGIBLE", isEligible: true, inCooldown: false };
      },
    });

    await portal.syncQuery({ routerId: "router-1", mac: "AA:BB:CC:DD:EE:01" });
    expect(trialStatusCalls).toEqual(["AA:BB:CC:DD:EE:01"]);
    expect(portal.getSnapshot().trialStatus?.status).toBe("ACTIVE");
    expect(portal.getSnapshot().session).toEqual({
      kind: "trial",
      status: "ACTIVE",
      planName: "10-Minute Free Trial",
      endTime,
    });
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false);

    await portal.syncQuery({
      routerId: "router-2",
      macAddress: "AA:BB:CC:DD:EE:01",
    });
    expect(trialStatusCalls).toEqual(["AA:BB:CC:DD:EE:01"]);

    await portal.syncQuery({
      routerId: "router-1",
      macAddress: "AA:BB:CC:DD:EE:02",
    });
    expect(trialStatusCalls).toEqual([
      "AA:BB:CC:DD:EE:01",
      "AA:BB:CC:DD:EE:02",
    ]);
    expect(portal.getSnapshot().trialStatus?.status).toBe("COOLDOWN");
    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().trialExpiredBanner).toBe(true);

    await portal.syncQuery({ routerId: "router-1", mac: "AA:BB:CC:DD:EE:03" });
    expect(portal.getSnapshot().trialStatus?.status).toBe("ELIGIBLE");
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false);
  });

  it("rejects startTrial immediately with error notice when router or mac is missing", async () => {
    const { portal, notices, startTrialCalls } = createHarness();

    await portal.syncQuery({ mac: "00:11:22:33:44:55" });
    await portal.startTrial();
    expect(startTrialCalls).toHaveLength(0);
    expect(notices).toEqual([
      { level: "error", message: "Please select your hotspot location first" },
    ]);

    portal.selectRouter("router-1");
    await portal.syncQuery({ routerId: "router-1" });
    await portal.startTrial();
    expect(startTrialCalls).toHaveLength(0);
    expect(notices).toEqual([
      { level: "error", message: "Please select your hotspot location first" },
      {
        level: "error",
        message: "Device MAC address not detected from hotspot redirect",
      },
    ]);
  });

  it("activates free trial on startTrial success even if best-effort connect fails", async () => {
    const { portal, notices, startTrialCalls, connectCalls } = createHarness({
      connect: async () => {
        throw new Error("Transient connect timeout");
      },
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      ip: "192.168.88.50",
    });
    await portal.startTrial();

    expect(startTrialCalls).toEqual([
      {
        routerId: "router-1",
        macAddress: "00:11:22:33:44:55",
        ipAddress: "192.168.88.50",
      },
    ]);
    expect(connectCalls).toEqual(["tok-trial-1"]);

    const snap = portal.getSnapshot();
    expect(snap.trialLoading).toBe(false);
    expect(snap.trialStatus?.status).toBe("ACTIVE");
    expect(snap.session).toEqual({
      kind: "trial",
      status: "ACTIVE",
      planName: "10-Minute Free Trial",
      endTime: new Date(1_700_000_000_000 + 600_000).toISOString(),
    });
    expect(snap.checkout).toEqual({ phase: "completed" });
    expect(snap.trialExpiredBanner).toBe(false);
    expect(notices).toEqual([
      { level: "success", message: "10-minute free trial activated!" },
    ]);

    portal.dismissPayment();
    expect(portal.getSnapshot().checkout).toEqual({ phase: "idle" });
  });

  it("transitions trialStatus to COOLDOWN and emits error notice on startTrial cooldown outcome", async () => {
    const { portal, notices } = createHarness({
      startTrial: async () => ({
        kind: "cooldown",
        remainingHours: 5,
        remainingMinutes: 20,
        remainingSeconds: 19200,
        cooldownEndsAt: "2026-01-02T00:00:00.000Z",
        message: "Free trial in cooldown. Next trial available in 5h 20m.",
      }),
    });

    await portal.syncQuery({ routerId: "router-1", mac: "00:11:22:33:44:55" });
    await portal.startTrial();

    const snap = portal.getSnapshot();
    expect(snap.trialLoading).toBe(false);
    expect(snap.session).toBeNull();
    expect(snap.checkout).toEqual({ phase: "idle" });
    expect(snap.trialStatus).toEqual({
      status: "COOLDOWN",
      isEligible: false,
      inCooldown: true,
      remainingHours: 5,
      remainingMinutes: 20,
      remainingSeconds: 19200,
      cooldownEndsAt: "2026-01-02T00:00:00.000Z",
    });
    expect(notices).toEqual([
      {
        level: "error",
        message: "Free trial in cooldown. Next trial available in 5h 20m.",
      },
    ]);
  });

  it("drives 1s MM:SS countdown, sets isWarning at <= 120s, and fires single-fire expiry at 0", async () => {
    const startNow = 1_700_000_000_000;
    const trialEnd = new Date(startNow + 122_000).toISOString();
    const { portal, fakeClock } = createHarness({
      initialNow: startNow,
      startTrial: async () => ({
        kind: "started",
        session: {
          id: "trial-1",
          sessionToken: "tok-trial-1",
          startTime: new Date(startNow).toISOString(),
          endTime: trialEnd,
          durationMinutes: 10,
        },
      }),
      connect: async () => ({
        planName: "10-Minute Free Trial",
        endTime: trialEnd,
      }),
    });

    await portal.syncQuery({ routerId: "router-1", mac: "00:11:22:33:44:55" });
    await portal.startTrial();

    expect(fakeClock.activeIntervalCount()).toBe(1);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "02:02",
      remainingSeconds: 122,
      isExpired: false,
      isWarning: false,
    });

    fakeClock.advanceBy(1000);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "02:01",
      remainingSeconds: 121,
      isExpired: false,
      isWarning: false,
    });

    fakeClock.advanceBy(1000);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "02:00",
      remainingSeconds: 120,
      isExpired: false,
      isWarning: true,
    });

    fakeClock.advanceBy(119_000);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "00:01",
      remainingSeconds: 1,
      isExpired: false,
      isWarning: true,
    });
    expect(portal.getSnapshot().session?.kind).toBe("trial");

    let updatesAfterExpiry = 0;
    const unsubscribe = portal.subscribe(() => {
      updatesAfterExpiry += 1;
    });

    fakeClock.advanceBy(1000);
    expect(updatesAfterExpiry).toBe(1);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "00:00",
      remainingSeconds: 0,
      isExpired: true,
      isWarning: false,
    });
    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().trialExpiredBanner).toBe(true);
    expect(fakeClock.activeIntervalCount()).toBe(0);

    fakeClock.advanceBy(5000);
    expect(updatesAfterExpiry).toBe(1);
    unsubscribe();
  });

  it("clears trial state when paid session activates and never disconnects paid session on trial expiry", async () => {
    const startNow = 1_700_000_000_000;
    const paidEnd = new Date(startNow + 3_600_000).toISOString();
    const { portal, fakeClock } = createHarness({
      initialNow: startNow,
      initiatePayment: async () => ({
        kind: "poll",
        reference: "chk_upgrade_1",
      }),
      getPaymentStatus: async () => ({
        status: "COMPLETED",
        sessionToken: "tok-paid-upgrade",
        plan: planA,
      }),
      connect: async (sessionToken) => {
        if (sessionToken === "tok-paid-upgrade") {
          return {
            planName: "1 Hour Pass",
            endTime: paidEnd,
          };
        }
        return {
          planName: "10-Minute Free Trial",
          endTime: new Date(startNow + 600_000).toISOString(),
        };
      },
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await portal.startTrial();
    expect(fakeClock.activeIntervalCount()).toBe(1);

    await portal.pay(planA);

    expect(fakeClock.activeIntervalCount()).toBe(0);
    expect(portal.getSnapshot().trialStatus).toBeNull();
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false);
    expect(portal.getSnapshot().trialCountdown).toEqual({
      display: "",
      remainingSeconds: 0,
      isExpired: false,
      isWarning: false,
    });
    expect(portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: paidEnd,
    });

    fakeClock.advanceBy(700_000);
    expect(portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: paidEnd,
    });
    expect(portal.getSnapshot().trialExpiredBanner).toBe(false);
  });

  it("cancels active trial countdown interval cleanly on dispose", async () => {
    const { portal, fakeClock } = createHarness();

    await portal.syncQuery({ routerId: "router-1", mac: "00:11:22:33:44:55" });
    await portal.startTrial();
    expect(fakeClock.activeIntervalCount()).toBe(1);

    let notifications = 0;
    portal.subscribe(() => {
      notifications += 1;
    });

    portal.dispose();
    expect(fakeClock.activeIntervalCount()).toBe(0);

    fakeClock.advanceBy(10_000);
    expect(notifications).toBe(0);
  });

  it("prompts for Guest Contact when missing, prefills URL params, validates trimmed fields, and resumes payment on valid submit", async () => {
    const { portal, initiatePaymentCalls, redirects } = createHarness({
      initiatePayment: async () => ({
        kind: "redirect",
        reference: "chk_live_1",
        authorizationUrl: "https://checkout.bachs.io/chk_live_1",
      }),
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      phone: "0712345678",
    });

    expect(portal.getSnapshot().guestContact.phone).toBe("0712345678");
    expect(portal.getSnapshot().guestContact.email).toBe("");

    await portal.pay(planA);
    expect(initiatePaymentCalls).toHaveLength(0);
    expect(portal.getSnapshot().guestContact).toEqual({
      isOpen: true,
      phone: "0712345678",
      email: "",
      errors: {},
      pendingPlan: planA,
    });

    portal.setGuestContact({ phone: "   " });
    await portal.submitGuestContact();
    expect(initiatePaymentCalls).toHaveLength(0);
    expect(portal.getSnapshot().guestContact.isOpen).toBe(true);
    expect(portal.getSnapshot().guestContact.errors).toEqual({
      phone: "Phone number is required",
      email: "Email address is required",
    });

    portal.setGuestContact({ phone: " 0712345678 " });
    expect(portal.getSnapshot().guestContact.errors).toEqual({
      phone: undefined,
      email: "Email address is required",
    });

    portal.setGuestContact({ email: " guest@example.com " });
    expect(portal.getSnapshot().guestContact.errors).toEqual({
      phone: undefined,
      email: undefined,
    });

    await portal.submitGuestContact();
    expect(portal.getSnapshot().guestContact.isOpen).toBe(false);
    expect(portal.getSnapshot().guestContact.pendingPlan).toBeNull();
    expect(initiatePaymentCalls).toEqual([
      {
        planId: "plan-1",
        amount: 50,
        macAddress: "00:11:22:33:44:55",
        phone: "0712345678",
        email: "guest@example.com",
      },
    ]);
    expect(redirects).toEqual(["https://checkout.bachs.io/chk_live_1"]);
    expect(portal.getSnapshot().checkout).toEqual({
      phase: "redirecting",
      plan: planA,
      reference: "chk_live_1",
    });
  });

  it("closes Guest Contact modal and clears pending plan on dismissGuestContact", async () => {
    const { portal, initiatePaymentCalls } = createHarness();

    await portal.syncQuery({ routerId: "router-1" });
    await portal.pay(planA);
    expect(portal.getSnapshot().guestContact.isOpen).toBe(true);

    portal.dismissGuestContact();
    expect(portal.getSnapshot().guestContact.isOpen).toBe(false);
    expect(portal.getSnapshot().guestContact.pendingPlan).toBeNull();
    expect(initiatePaymentCalls).toHaveLength(0);
  });

  it("skips Guest Contact modal when phone and email are provided in URL and resets checkout on initiatePayment error", async () => {
    const { portal, initiatePaymentCalls, notices } = createHarness({
      initiatePayment: async () => {
        throw new Error("Gateway unavailable");
      },
    });

    await portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await portal.pay(planA);

    expect(portal.getSnapshot().guestContact.isOpen).toBe(false);
    expect(initiatePaymentCalls).toHaveLength(1);
    expect(portal.getSnapshot().checkout).toEqual({ phase: "idle" });
    expect(notices).toEqual([
      { level: "error", message: "Gateway unavailable" },
    ]);
  });

  it("polls every 10s on PENDING and activates paid session via best-effort connect on COMPLETED", async () => {
    const startNow = 1_700_000_000_000;
    const connectedEnd = new Date(startNow + 3_600_000).toISOString();
    let pollAttempt = 0;
    const { portal, paymentStatusCalls, connectCalls, notices, fakeClock } =
      createHarness({
        initialNow: startNow,
        initiatePayment: async () => ({
          kind: "poll",
          reference: "chk_mock_1",
        }),
        getPaymentStatus: async () => {
          pollAttempt += 1;
          if (pollAttempt < 3) {
            return { status: "PENDING" };
          }
          return {
            status: "COMPLETED",
            sessionToken: "tok-paid-1",
            plan: planA,
          };
        },
        connect: async () => ({
          planName: "1 Hour Pass",
          endTime: connectedEnd,
        }),
      });

    await portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await portal.pay(planA);

    expect(paymentStatusCalls).toHaveLength(1);
    expect(paymentStatusCalls[0]).toEqual({
      reference: "chk_mock_1",
      contact: { phone: "0712345678", email: "guest@example.com" },
    });
    expect(portal.getSnapshot().checkout).toEqual({
      phase: "verifying",
      reference: "chk_mock_1",
      plan: planA,
    });
    expect(fakeClock.activeTimeoutCount()).toBe(1);

    fakeClock.advanceBy(10_000);
    await flushMicrotasks();
    expect(paymentStatusCalls).toHaveLength(2);
    expect(portal.getSnapshot().checkout.phase).toBe("verifying");

    fakeClock.advanceBy(10_000);
    await flushMicrotasks();

    expect(paymentStatusCalls).toHaveLength(3);
    expect(connectCalls).toEqual(["tok-paid-1"]);
    expect(fakeClock.activeTimeoutCount()).toBe(0);
    expect(portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: connectedEnd,
    });
    expect(portal.getSnapshot().checkout).toEqual({
      phase: "completed",
      plan: planA,
    });
    expect(notices).toEqual([
      { level: "success", message: "Payment confirmed!" },
      { level: "success", message: "Connected to internet successfully!" },
    ]);
  });

  it("falls back to clock-derived expiry when connect fails or sessionToken is missing on COMPLETED", async () => {
    const startNow = 1_700_000_000_000;
    const { portal, connectCalls, notices } = createHarness({
      initialNow: startNow,
      initiatePayment: async () => ({
        kind: "poll",
        reference: "chk_mock_fallback",
      }),
      getPaymentStatus: async () => ({
        status: "COMPLETED",
        sessionToken: "tok-fail-connect",
        plan: planB,
      }),
      connect: async () => {
        throw new Error("Router offline");
      },
    });

    await portal.syncQuery({
      routerId: "router-2",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await portal.pay(planB);

    expect(connectCalls).toEqual(["tok-fail-connect"]);
    expect(portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "24 Hours Unlimited",
      endTime: new Date(startNow + 24 * 3_600_000).toISOString(),
    });
    expect(portal.getSnapshot().checkout).toEqual({
      phase: "completed",
      plan: planB,
    });
    expect(notices).toEqual([
      { level: "success", message: "Payment confirmed!" },
    ]);
  });

  it("stops polling immediately on FAILED and CANCELLED payment statuses", async () => {
    const failedHarness = createHarness({
      initiatePayment: async () => ({ kind: "poll", reference: "chk_fail" }),
      getPaymentStatus: async () => ({ status: "FAILED" }),
    });

    await failedHarness.portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await failedHarness.portal.pay(planA);

    expect(failedHarness.fakeClock.activeTimeoutCount()).toBe(0);
    expect(failedHarness.portal.getSnapshot().checkout).toEqual({
      phase: "failed",
      message: "Payment failed. Please try again.",
    });
    expect(failedHarness.notices).toEqual([
      { level: "error", message: "Payment failed. Please try again." },
    ]);

    const cancelledHarness = createHarness({
      initiatePayment: async () => ({ kind: "poll", reference: "chk_cancel" }),
      getPaymentStatus: async () => ({ status: "CANCELLED" }),
    });

    await cancelledHarness.portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await cancelledHarness.portal.pay(planA);

    expect(cancelledHarness.fakeClock.activeTimeoutCount()).toBe(0);
    expect(cancelledHarness.portal.getSnapshot().checkout).toEqual({
      phase: "cancelled",
    });
    expect(cancelledHarness.notices).toEqual([
      { level: "error", message: "Payment cancelled — try again" },
    ]);
  });

  it("times out after 30 PENDING poll attempts and transitions to failed after 30 poll errors", async () => {
    const pendingHarness = createHarness({
      initiatePayment: async () => ({
        kind: "poll",
        reference: "chk_pending_timeout",
      }),
      getPaymentStatus: async () => ({ status: "PENDING" }),
    });

    await pendingHarness.portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await pendingHarness.portal.pay(planA);

    for (let i = 0; i < 29; i += 1) {
      expect(pendingHarness.portal.getSnapshot().checkout.phase).toBe(
        "verifying"
      );
      pendingHarness.fakeClock.advanceBy(10_000);
      await flushMicrotasks();
    }

    expect(pendingHarness.paymentStatusCalls).toHaveLength(30);
    expect(pendingHarness.fakeClock.activeTimeoutCount()).toBe(0);
    expect(pendingHarness.portal.getSnapshot().checkout).toEqual({
      phase: "timeout",
    });
    expect(pendingHarness.notices).toEqual([
      {
        level: "error",
        message: "Payment verification timed out. Please contact support.",
      },
    ]);

    const errorHarness = createHarness({
      initiatePayment: async () => ({
        kind: "poll",
        reference: "chk_err_exhaust",
      }),
      getPaymentStatus: async () => {
        throw new Error("502 Bad Gateway");
      },
    });

    await errorHarness.portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await errorHarness.portal.pay(planA);

    for (let i = 0; i < 29; i += 1) {
      errorHarness.fakeClock.advanceBy(10_000);
      await flushMicrotasks();
    }

    expect(errorHarness.paymentStatusCalls).toHaveLength(30);
    expect(errorHarness.fakeClock.activeTimeoutCount()).toBe(0);
    expect(errorHarness.portal.getSnapshot().checkout).toEqual({
      phase: "failed",
      message: "Unable to verify payment status",
    });
    expect(errorHarness.notices).toEqual([
      { level: "error", message: "Unable to verify payment status" },
    ]);
  });

  it("deduplicates checkoutId and paymentCancelled query parameters across repeated syncQuery calls", async () => {
    const checkoutHarness = createHarness({
      getPaymentStatus: async () => ({ status: "PENDING" }),
    });

    await checkoutHarness.portal.syncQuery({
      routerId: "router-1",
      checkoutId: "chk_return_1",
    });
    await checkoutHarness.portal.syncQuery({
      routerId: "router-1",
      checkoutId: "chk_return_1",
    });
    expect(checkoutHarness.paymentStatusCalls).toHaveLength(1);
    expect(checkoutHarness.portal.getSnapshot().checkout).toEqual({
      phase: "verifying",
      reference: "chk_return_1",
      plan: undefined,
    });

    await checkoutHarness.portal.syncQuery({
      routerId: "router-1",
      checkoutId: "chk_return_2",
    });
    expect(checkoutHarness.paymentStatusCalls).toHaveLength(2);

    const cancelHarness = createHarness();
    await cancelHarness.portal.syncQuery({
      routerId: "router-1",
      paymentCancelled: "true",
    });
    await cancelHarness.portal.syncQuery({
      routerId: "router-1",
      paymentCancelled: "true",
    });

    expect(cancelHarness.portal.getSnapshot().checkout).toEqual({
      phase: "cancelled",
    });
    expect(cancelHarness.notices).toEqual([
      { level: "error", message: "Payment cancelled — try again" },
    ]);
  });

  it("cancels pending poll timers and invalidates in-flight poll responses on retry, dismissPayment, and dispose", async () => {
    let resolveInFlight!: (value: NormalizedPaymentStatus) => void;
    let callIndex = 0;
    const { portal, paymentStatusCalls, fakeClock, notices } = createHarness({
      initiatePayment: async () => ({
        kind: "poll",
        reference: `chk_${callIndex + 1}`,
      }),
      getPaymentStatus: async () => {
        callIndex += 1;
        if (callIndex === 1) {
          return { status: "PENDING" };
        }
        if (callIndex === 2) {
          return new Promise<NormalizedPaymentStatus>((resolve) => {
            resolveInFlight = resolve;
          });
        }
        return { status: "PENDING" };
      },
    });

    await portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });

    await portal.pay(planA);
    expect(fakeClock.activeTimeoutCount()).toBe(1);

    fakeClock.advanceBy(10_000);
    expect(paymentStatusCalls).toHaveLength(2);

    portal.dismissPayment();
    expect(portal.getSnapshot().checkout).toEqual({ phase: "idle" });
    expect(fakeClock.activeTimeoutCount()).toBe(0);

    resolveInFlight({
      status: "COMPLETED",
      sessionToken: "stale-tok",
      plan: planA,
    });
    await flushMicrotasks();
    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().checkout).toEqual({ phase: "idle" });
    expect(notices).toEqual([]);

    const retryHarness = createHarness({
      initiatePayment: async () => ({ kind: "poll", reference: "chk_retry" }),
      getPaymentStatus: async () => ({ status: "PENDING" }),
    });
    await retryHarness.portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
      email: "guest@example.com",
    });
    await retryHarness.portal.pay(planA);
    expect(retryHarness.fakeClock.activeTimeoutCount()).toBe(1);
    await retryHarness.portal.pay(planA);
    expect(retryHarness.fakeClock.activeTimeoutCount()).toBe(1);
    retryHarness.portal.dispose();
    expect(retryHarness.fakeClock.activeTimeoutCount()).toBe(0);
  });

  it("does not overwrite an active paid session when in-flight startTrial or trial connect completes late", async () => {
    const startNow = 1_700_000_000_000;
    const paidEnd = new Date(startNow + 3_600_000).toISOString();

    let resolveStartTrial!: (outcome: TrialStartOutcome) => void;
    const harnessA = createHarness({
      initialNow: startNow,
      startTrial: () =>
        new Promise<TrialStartOutcome>((resolve) => {
          resolveStartTrial = resolve;
        }),
      initiatePayment: async () => ({ kind: "poll", reference: "chk_race_1" }),
      getPaymentStatus: async () => ({
        status: "COMPLETED",
        sessionToken: "tok-paid-race-1",
        plan: planA,
      }),
      connect: async () => ({
        planName: "1 Hour Pass",
        endTime: paidEnd,
      }),
    });

    await harnessA.portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      phone: "0712345678",
      email: "guest@example.com",
    });

    const trialPromiseA = harnessA.portal.startTrial();
    await harnessA.portal.pay(planA);
    expect(harnessA.portal.getSnapshot().session?.kind).toBe("paid");

    resolveStartTrial({
      kind: "started",
      session: {
        id: "trial-late-1",
        sessionToken: "tok-trial-late-1",
        startTime: new Date(startNow).toISOString(),
        endTime: new Date(startNow + 600_000).toISOString(),
        durationMinutes: 10,
      },
    });
    await trialPromiseA;

    expect(harnessA.portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: paidEnd,
    });
    expect(harnessA.portal.getSnapshot().checkout).toEqual({
      phase: "completed",
      plan: planA,
    });
    expect(harnessA.portal.getSnapshot().trialLoading).toBe(false);
    expect(harnessA.portal.getSnapshot().trialStatus).toBeNull();
    expect(harnessA.fakeClock.activeIntervalCount()).toBe(0);
    expect(harnessA.notices).toEqual([
      { level: "success", message: "Payment confirmed!" },
      { level: "success", message: "Connected to internet successfully!" },
    ]);

    let resolveTrialConnect!: (result: ConnectResult) => void;
    const harnessB = createHarness({
      initialNow: startNow,
      initiatePayment: async () => ({ kind: "poll", reference: "chk_race_2" }),
      getPaymentStatus: async () => ({
        status: "COMPLETED",
        sessionToken: "tok-paid-race-2",
        plan: planA,
      }),
      connect: (token) => {
        if (token === "tok-trial-1") {
          return new Promise<ConnectResult>((resolve) => {
            resolveTrialConnect = resolve;
          });
        }
        return Promise.resolve({
          planName: "1 Hour Pass",
          endTime: paidEnd,
        });
      },
    });

    await harnessB.portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      phone: "0712345678",
      email: "guest@example.com",
    });

    const trialPromiseB = harnessB.portal.startTrial();
    await flushMicrotasks();
    await harnessB.portal.pay(planA);
    expect(harnessB.portal.getSnapshot().session?.kind).toBe("paid");

    resolveTrialConnect({
      planName: "10-Minute Free Trial",
      endTime: new Date(startNow + 600_000).toISOString(),
    });
    await trialPromiseB;

    expect(harnessB.portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: paidEnd,
    });
    expect(harnessB.portal.getSnapshot().checkout).toEqual({
      phase: "completed",
      plan: planA,
    });
    expect(harnessB.portal.getSnapshot().trialLoading).toBe(false);
    expect(harnessB.portal.getSnapshot().trialStatus).toBeNull();
    expect(harnessB.fakeClock.activeIntervalCount()).toBe(0);
    expect(harnessB.notices).toEqual([
      { level: "success", message: "Payment confirmed!" },
      { level: "success", message: "Connected to internet successfully!" },
    ]);
  });

  it("cancels in-flight fulfillment polling when startTrial activates a trial session", async () => {
    const startNow = 1_700_000_000_000;
    let pollAttempt = 0;
    let resolveInFlightPoll!: (value: NormalizedPaymentStatus) => void;
    const { portal, fakeClock, connectCalls, notices } = createHarness({
      initialNow: startNow,
      initiatePayment: async () => ({
        kind: "poll",
        reference: "chk_poll_vs_trial",
      }),
      getPaymentStatus: async () => {
        pollAttempt += 1;
        if (pollAttempt === 1) {
          return { status: "PENDING" };
        }
        return new Promise<NormalizedPaymentStatus>((resolve) => {
          resolveInFlightPoll = resolve;
        });
      },
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "00:11:22:33:44:55",
      phone: "0712345678",
      email: "guest@example.com",
    });

    await portal.pay(planA);
    expect(fakeClock.activeTimeoutCount()).toBe(1);

    fakeClock.advanceBy(10_000);
    await portal.startTrial();

    expect(fakeClock.activeTimeoutCount()).toBe(0);
    expect(portal.getSnapshot().session?.kind).toBe("trial");
    expect(portal.getSnapshot().checkout).toEqual({ phase: "completed" });

    resolveInFlightPoll({
      status: "COMPLETED",
      sessionToken: "tok-stale-paid",
      plan: planA,
    });
    await flushMicrotasks();

    expect(portal.getSnapshot().session?.kind).toBe("trial");
    expect(portal.getSnapshot().checkout).toEqual({ phase: "completed" });
    expect(connectCalls).toEqual(["tok-trial-1"]);
    expect(notices).toEqual([
      { level: "success", message: "10-minute free trial activated!" },
    ]);
  });

  it("re-prompts for Guest Contact on pay when user clears a URL-prefilled field and dismisses", async () => {
    const { portal, initiatePaymentCalls } = createHarness();

    await portal.syncQuery({
      routerId: "router-1",
      phone: "0712345678",
    });

    await portal.pay(planA);
    expect(portal.getSnapshot().guestContact.isOpen).toBe(true);

    portal.setGuestContact({ phone: "", email: "guest@example.com" });
    portal.dismissGuestContact();
    expect(portal.getSnapshot().guestContact.isOpen).toBe(false);

    await portal.pay(planA);
    expect(initiatePaymentCalls).toHaveLength(0);
    expect(portal.getSnapshot().guestContact).toEqual({
      isOpen: true,
      phone: "",
      email: "guest@example.com",
      errors: {},
      pendingPlan: planA,
    });
  });

  it("falls back to secondary URL params when primary params are whitespace-only", async () => {
    const { portal, trialStatusCalls, startTrialCalls, notices } =
      createHarness();

    await portal.syncQuery({
      routerId: "   ",
      router: "router-1",
      mac: "   ",
      macAddress: "AA:BB:CC:DD:EE:01",
      ip: "  ",
      ipAddress: "10.0.0.42",
      paymentCancelled: "   ",
      cancelled: "true",
    });

    expect(portal.getSnapshot().selectedRouter).toEqual(routerA);
    expect(trialStatusCalls).toEqual(["AA:BB:CC:DD:EE:01"]);
    expect(portal.getSnapshot().checkout).toEqual({ phase: "cancelled" });
    expect(notices).toEqual([
      { level: "error", message: "Payment cancelled — try again" },
    ]);

    await portal.startTrial();
    expect(startTrialCalls).toEqual([
      {
        routerId: "router-1",
        macAddress: "AA:BB:CC:DD:EE:01",
        ipAddress: "10.0.0.42",
      },
    ]);
  });

  it("loads operator branding via getPortalBootstrap for slug and handles 404 portalNotFound", async () => {
    const portal = createCaptivePortalModule({
      transport: {
        getPortalBootstrap: async ({ slug }) => {
          if (slug === "missing") {
            throw new HttpError({ status: 404, message: "Portal not found" });
          }
          return {
            operator: {
              id: "op-1",
              name: "Alpha WiFi",
              slug: "alpha-wifi",
              logoUrl: "https://cdn.example.com/alpha.png",
              supportPhone: "+2348011111111",
              freeTrialEnabled: true,
              freeTrialDurationMinutes: 25,
            },
            routers: [routerA],
            plans: [planA],
          };
        },
        getRouters: async () => [],
        getPlans: async () => [],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
          freeTrialEnabled: true,
          durationMinutes: 25,
        }),
        startTrial: async () => ({
          kind: "started",
          session: {
            id: "s-1",
            sessionToken: "tok-1",
            startTime: "2026-01-01T00:00:00.000Z",
            endTime: "2026-01-01T00:25:00.000Z",
            durationMinutes: 25,
          },
        }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({
          planName: "25-Minute Free Trial",
          endTime: "2026-01-01T00:25:00.000Z",
        }),
      },
      navigation: {
        setRouterId: () => {},
        redirectTo: () => {},
      },
      clock: createFakeClock().clock,
      notifier: () => {},
    });

    await portal.syncQuery({ slug: "alpha-wifi" });
    expect(portal.getSnapshot().branding?.name).toBe("Alpha WiFi");
    expect(portal.getSnapshot().branding?.freeTrialDurationMinutes).toBe(25);
    expect(portal.getSnapshot().selectedRouter).toEqual(routerA);
    expect(portal.getSnapshot().displayedPlans).toEqual([planA]);
    expect(portal.getSnapshot().portalNotFound).toBe(false);

    await portal.syncQuery({ slug: "missing" });
    expect(portal.getSnapshot().portalNotFound).toBe(true);
    expect(portal.getSnapshot().branding).toBeNull();
  });

  it("auto-resumes active paid and trial sessions on syncQuery and falls through to trial status when inactive", async () => {
    const resumeCalls: Array<{
      macAddress: string;
      routerId: string;
      ipAddress?: string;
    }> = [];
    let trialStatusCalls = 0;
    const { clock } = createFakeClock(1_700_000_000_000);

    const createPortalWithResume = (
      resumeResult:
        | { active: false }
        | {
            active: true;
            session: {
              id: string;
              kind: "trial" | "paid";
              planName: string;
              startTime: string;
              endTime: string;
              routerId: string;
            };
          }
    ) =>
      createCaptivePortalModule({
        transport: {
          getRouters: async () => [routerA],
          getPlans: async () => [planA],
          getTrialStatus: async () => {
            trialStatusCalls += 1;
            return { status: "ELIGIBLE", isEligible: true, inCooldown: false };
          },
          startTrial: async () => ({
            kind: "started",
            session: {
              id: "t-1",
              sessionToken: "tok-1",
              startTime: "2026-01-01T00:00:00.000Z",
              endTime: "2026-01-01T00:10:00.000Z",
              durationMinutes: 10,
            },
          }),
          initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
          getPaymentStatus: async () => ({ status: "PENDING" }),
          connect: async () => ({}),
          resumeSession: async (req) => {
            resumeCalls.push(req);
            return resumeResult;
          },
        },
        navigation: { setRouterId: () => {}, redirectTo: () => {} },
        clock,
        notifier: () => {},
      });

    const paidPortal = createPortalWithResume({
      active: true,
      session: {
        id: "sess-paid",
        kind: "paid",
        planName: "1 Hour Pass",
        startTime: new Date(1_700_000_000_000 - 60_000).toISOString(),
        endTime: new Date(1_700_000_000_000 + 3_540_000).toISOString(),
        routerId: "router-1",
      },
    });

    await paidPortal.syncQuery({
      routerId: "router-1",
      mac: "aa:bb:cc:dd:ee:ff",
      ip: "10.5.50.10",
    });

    expect(resumeCalls).toEqual([
      {
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId: "router-1",
        ipAddress: "10.5.50.10",
      },
    ]);
    expect(paidPortal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime: new Date(1_700_000_000_000 + 3_540_000).toISOString(),
    });
    expect(trialStatusCalls).toBe(0);

    const trialPortal = createPortalWithResume({
      active: true,
      session: {
        id: "sess-trial",
        kind: "trial",
        planName: "10-Minute Free Trial",
        startTime: new Date(1_700_000_000_000).toISOString(),
        endTime: new Date(1_700_000_000_000 + 600_000).toISOString(),
        routerId: "router-1",
      },
    });

    await trialPortal.syncQuery({
      routerId: "router-1",
      macAddress: "11:22:33:44:55:66",
    });

    expect(trialPortal.getSnapshot().session?.kind).toBe("trial");
    expect(trialPortal.getSnapshot().trialCountdown.display).toBe("10:00");
    expect(trialStatusCalls).toBe(0);

    const fallbackPortal = createPortalWithResume({ active: false });
    await fallbackPortal.syncQuery({
      routerId: "router-1",
      mac: "22:33:44:55:66:77",
    });

    expect(fallbackPortal.getSnapshot().session).toBeNull();
    expect(trialStatusCalls).toBe(1);
  });

  it("clears active paid session and shows target router plans when switching from router-1 to router-2", async () => {
    const { clock } = createFakeClock(1_700_000_000_000);
    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA, routerB],
        getPlans: async () => [planA, planB],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({
          kind: "started",
          session: {
            id: "t-1",
            sessionToken: "tok-1",
            startTime: "2026-01-01T00:00:00.000Z",
            endTime: "2026-01-01T00:10:00.000Z",
            durationMinutes: 10,
          },
        }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        resumeSession: async (req) => {
          if (req.routerId === "router-1") {
            return {
              active: true,
              session: {
                id: "sess-paid-r1",
                kind: "paid",
                planName: "1 Hour Pass",
                startTime: new Date(1_700_000_000_000 - 60_000).toISOString(),
                endTime: new Date(1_700_000_000_000 + 3_540_000).toISOString(),
                routerId: "router-1",
              },
            };
          }
          return { active: false };
        },
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: () => {},
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "aa:bb:cc:dd:ee:ff",
      ip: "10.5.50.10",
    });

    expect(portal.getSnapshot().selectedRouter?.id).toBe("router-1");
    expect(portal.getSnapshot().session?.kind).toBe("paid");
    expect(portal.getSnapshot().displayedPlans).toEqual([planA]);

    portal.selectRouter("router-2");

    expect(portal.getSnapshot().selectedRouter?.id).toBe("router-2");
    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().displayedPlans).toEqual([planB]);

    await portal.syncQuery({
      routerId: "router-2",
      mac: "aa:bb:cc:dd:ee:ff",
      ip: "10.5.50.10",
    });

    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().displayedPlans).toEqual([planB]);
  });

  it("does not activate trial countdown on router-2 when active trial belongs to router-1", async () => {
    const { clock } = createFakeClock(1_700_000_000_000);
    const trialEnd = new Date(1_700_000_000_000 + 300_000).toISOString();
    const trialStart = new Date(1_700_000_000_000 - 60_000).toISOString();
    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA, routerB],
        getPlans: async () => [planA, planB],
        getTrialStatus: async () => ({
          status: "ACTIVE",
          isEligible: false,
          inCooldown: false,
          durationMinutes: 10,
          session: {
            id: "trial-r1",
            sessionToken: "tok-trial-r1",
            startTime: trialStart,
            endTime: trialEnd,
            routerId: "router-1",
          },
        }),
        startTrial: async () => ({
          kind: "started",
          session: {
            id: "trial-r1",
            sessionToken: "tok-trial-r1",
            startTime: trialStart,
            endTime: trialEnd,
            durationMinutes: 10,
          },
        }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        resumeSession: async (req) => {
          if (req.routerId === "router-1") {
            return {
              active: true,
              session: {
                id: "trial-r1",
                kind: "trial",
                planName: "10-Min Free Trial",
                startTime: trialStart,
                endTime: trialEnd,
                routerId: "router-1",
              },
            };
          }
          return { active: false };
        },
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: () => {},
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "aa:bb:cc:dd:ee:ff",
      ip: "10.5.50.10",
    });

    expect(portal.getSnapshot().selectedRouter?.id).toBe("router-1");
    expect(portal.getSnapshot().session?.kind).toBe("trial");
    expect(portal.getSnapshot().trialCountdown.remainingSeconds).toBe(300);

    portal.selectRouter("router-2");

    await portal.syncQuery({
      routerId: "router-2",
      mac: "aa:bb:cc:dd:ee:ff",
      ip: "10.5.50.10",
    });

    expect(portal.getSnapshot().selectedRouter?.id).toBe("router-2");
    expect(portal.getSnapshot().session).toBeNull();
    expect(portal.getSnapshot().trialCountdown.remainingSeconds).toBe(0);
    expect(portal.getSnapshot().trialStatus?.status).toBe("ACTIVE");
  });

  it("auto-selects voucher tab and prefills code from ?voucher= query param, redeems, persists to storage, and clears on dismiss or expiry", async () => {
    const { clock } = createFakeClock(1_700_000_000_000);
    const notices: PortalNotice[] = [];
    let storedRecord: {
      voucherCode: string;
      planName: string;
      endTime: string;
      routerId: string;
    } | null = null;
    const redeemCalls: Array<{
      code: string;
      routerId: string;
      macAddress?: string;
      ipAddress?: string;
      slug?: string;
    }> = [];

    const storage = {
      readVoucherSession: () => storedRecord,
      writeVoucherSession: (record: {
        voucherCode: string;
        planName: string;
        endTime: string;
        routerId: string;
      }) => {
        storedRecord = record;
      },
      clearVoucherSession: () => {
        storedRecord = null;
      },
    };

    const endTime = new Date(
      1_700_000_000_000 + 24 * 3600 * 1000
    ).toISOString();

    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA],
        getPlans: async () => [planA],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({ kind: "cooldown" }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        redeemVoucher: async (req) => {
          redeemCalls.push(req);
          return {
            sessionToken: "tok-v-1",
            plan: {
              id: planA.id,
              name: planA.name,
              price: planA.price,
              duration: planA.duration,
              dataLimit: planA.dataLimit,
              speedLimit: planA.speedLimit,
            },
            startTime: new Date(1_700_000_000_000).toISOString(),
            endTime,
            voucherCode: "A7K9",
            transferred: false,
          };
        },
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: (n) => notices.push(n),
      storage,
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "aa:bb:cc:dd:ee:01",
      ip: "192.168.88.50",
      voucher: " a7k9 ",
    });

    expect(portal.getSnapshot().activeTab).toBe("voucher");
    expect(portal.getSnapshot().voucherCode).toBe("A7K9");

    await portal.redeemVoucher();

    expect(redeemCalls).toEqual([
      {
        code: "A7K9",
        routerId: "router-1",
        macAddress: "aa:bb:cc:dd:ee:01",
        ipAddress: "192.168.88.50",
        slug: undefined,
      },
    ]);
    expect(portal.getSnapshot().session).toEqual({
      kind: "paid",
      status: "ACTIVE",
      planName: "1 Hour Pass",
      endTime,
      voucherCode: "A7K9",
      transferred: false,
    });
    expect(storedRecord).toEqual({
      voucherCode: "A7K9",
      planName: "1 Hour Pass",
      endTime,
      routerId: "router-1",
    });

    const reloadedPortal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA],
        getPlans: async () => [planA],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({ kind: "cooldown" }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: () => {},
      storage,
    });

    await reloadedPortal.syncQuery({ routerId: "router-1" });
    expect(reloadedPortal.getSnapshot().session?.voucherCode).toBe("A7K9");

    reloadedPortal.dismissVoucherSession();
    expect(storedRecord).toBeNull();
    expect(reloadedPortal.getSnapshot().session).toBeNull();
  });

  it("sets inline voucherError when redeemVoucher fails", async () => {
    const { clock } = createFakeClock(1_700_000_000_000);
    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA],
        getPlans: async () => [planA],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({ kind: "cooldown" }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        redeemVoucher: async () => {
          throw new HttpError({
            status: 404,
            message: "Voucher code not found",
            payload: {
              success: false,
              code: "VOUCHER_NOT_FOUND",
              error: "Voucher code not found",
            },
          });
        },
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: () => {},
    });

    await portal.syncQuery({ routerId: "router-1" });
    portal.setActiveTab("voucher");
    portal.setVoucherCode("ZZZZ");
    await portal.redeemVoucher();

    expect(portal.getSnapshot().voucherSubmitting).toBe(false);
    expect(portal.getSnapshot().voucherError).toBe("Voucher code not found");
    expect(portal.getSnapshot().session).toBeNull();
  });

  it("sets transferred flag and notifies user when voucher session is transferred from another device", async () => {
    const startNow = 1_700_000_000_000;
    const endTime = new Date(startNow + 2 * 3_600_000).toISOString();
    const { clock } = createFakeClock(startNow);
    const notices: PortalNotice[] = [];

    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA],
        getPlans: async () => [planA],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({ kind: "cooldown" }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        redeemVoucher: async () => ({
          sessionToken: "tok-handover",
          plan: {
            id: planA.id,
            name: planA.name,
            price: planA.price,
            duration: planA.duration,
            dataLimit: planA.dataLimit,
            speedLimit: planA.speedLimit,
          },
          startTime: new Date(startNow - 3_600_000).toISOString(),
          endTime,
          voucherCode: "HND1",
          transferred: true,
        }),
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: (notice) => notices.push(notice),
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "AA:BB:CC:DD:EE:20",
      voucher: "HND1",
    });
    await portal.redeemVoucher();

    expect(portal.getSnapshot().session?.transferred).toBe(true);
    expect(notices).toContainEqual({
      level: "success",
      message:
        "Voucher transferred to this device — previous device disconnected",
    });
  });

  it("clears stale localStorage voucher and does not restore an ACTIVE session when resumeSession returns inactive", async () => {
    const startNow = 1_700_000_000_000;
    const { clock } = createFakeClock(startNow);
    let storedRecord: {
      voucherCode: string;
      planName: string;
      endTime: string;
      routerId: string;
    } | null = {
      voucherCode: "K7M2",
      planName: "Daily 24h",
      endTime: new Date(startNow + 24 * 3_600_000).toISOString(),
      routerId: "router-1",
    };

    const storage = {
      readVoucherSession: () => storedRecord,
      writeVoucherSession: (record: {
        voucherCode: string;
        planName: string;
        endTime: string;
        routerId: string;
      }) => {
        storedRecord = record;
      },
      clearVoucherSession: () => {
        storedRecord = null;
      },
    };

    const portal = createCaptivePortalModule({
      transport: {
        getRouters: async () => [routerA],
        getPlans: async () => [planA],
        getTrialStatus: async () => ({
          status: "ELIGIBLE",
          isEligible: true,
          inCooldown: false,
        }),
        startTrial: async () => ({ kind: "cooldown" }),
        initiatePayment: async () => ({ kind: "poll", reference: "ref-1" }),
        getPaymentStatus: async () => ({ status: "PENDING" }),
        connect: async () => ({}),
        resumeSession: async () => ({ active: false }),
      },
      navigation: { setRouterId: () => {}, redirectTo: () => {} },
      clock,
      notifier: () => {},
      storage,
    });

    await portal.syncQuery({
      routerId: "router-1",
      mac: "AA:BB:CC:DD:EE:01",
    });

    expect(portal.getSnapshot().session).toBeNull();
    expect(storedRecord).toBeNull();
  });
});
