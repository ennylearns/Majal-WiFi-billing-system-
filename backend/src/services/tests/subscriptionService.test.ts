import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createMockPrisma } from "../../test-utils/mockPrisma";
import {
  SubscriptionService,
  createPlatformBillingGateway,
} from "../subscriptionService";

const DAY_MS = 24 * 60 * 60 * 1000;

function makeClock(initialIso: string) {
  let current = new Date(initialIso).getTime();
  return {
    now: () => new Date(current),
    advanceDays: (days: number) => {
      current += days * DAY_MS;
    },
    setIso: (iso: string) => {
      current = new Date(iso).getTime();
    },
  };
}

describe("SubscriptionService - Status Evaluation", () => {
  test("evaluates TRIAL -> GRACE (3 days) -> SOFT_LOCKED deterministically via Clock", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-01T00:00:00.000Z");
    const service = new SubscriptionService(prisma, { clock });

    const operator = await prisma.operator.create({
      data: {
        name: "Test ISP",
        slug: "test-isp",
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date("2026-06-08T00:00:00.000Z"),
      },
    });

    assert.equal(await service.getEffectiveStatus(operator.id), "TRIAL");

    clock.advanceDays(7);
    assert.equal(await service.getEffectiveStatus(operator.id), "TRIAL");

    clock.setIso("2026-06-08T00:00:01.000Z");
    assert.equal(await service.getEffectiveStatus(operator.id), "GRACE");

    clock.setIso("2026-06-11T00:00:00.000Z");
    assert.equal(await service.getEffectiveStatus(operator.id), "GRACE");

    clock.setIso("2026-06-11T00:00:01.000Z");
    assert.equal(await service.getEffectiveStatus(operator.id), "SOFT_LOCKED");
  });

  test("evaluates billingExempt as EXEMPT and SUSPENDED as SUSPENDED", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-20T00:00:00.000Z");
    const service = new SubscriptionService(prisma, { clock });

    const exemptOp = await prisma.operator.create({
      data: {
        name: "Majal ISP",
        slug: "majal-isp",
        billingExempt: true,
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });

    const suspendedOp = await prisma.operator.create({
      data: {
        name: "Suspended ISP",
        slug: "suspended-isp",
        billingExempt: false,
        subscriptionStatus: "SUSPENDED",
        subscriptionExpiresAt: new Date("2026-07-01T00:00:00.000Z"),
      },
    });

    assert.equal(await service.getEffectiveStatus(exemptOp.id), "EXEMPT");
    assert.equal(await service.getEffectiveStatus(suspendedOp.id), "SUSPENDED");
  });

  test("evaluates ACTIVE subscription through 3-day GRACE into SOFT_LOCKED", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-01T00:00:00.000Z");
    const service = new SubscriptionService(prisma, { clock });

    const operator = await prisma.operator.create({
      data: {
        name: "Paid ISP",
        slug: "paid-isp",
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: new Date("2026-07-01T00:00:00.000Z"),
      },
    });

    assert.equal(await service.getEffectiveStatus(operator.id), "ACTIVE");

    clock.setIso("2026-07-02T00:00:00.000Z");
    assert.equal(await service.getEffectiveStatus(operator.id), "GRACE");

    clock.setIso("2026-07-04T00:00:01.000Z");
    assert.equal(await service.getEffectiveStatus(operator.id), "SOFT_LOCKED");
  });

  test("initiateCheckout creates SubscriptionPayment and handlePlatformWebhook unlocks and extends by 30 days idempotently", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-15T00:00:00.000Z");

    const fakeGateway = {
      initiateTransaction: async (params: any) => ({
        reference: "plat_ref_123",
        access_code: "ac_123",
        authorization_url: "https://checkout.bachs.io/plat_ref_123",
        metadata: params.metadata,
      }),
      verifyTransaction: async () => ({ status: "PAID", amount: 8000 }),
      verifyWebhookSignature: (_raw: any, sig: string) => sig === "valid_sig",
    };

    const service = new SubscriptionService(prisma, {
      clock,
      platformGateway: fakeGateway,
    });

    const operator = await prisma.operator.create({
      data: {
        name: "Locked ISP",
        slug: "locked-isp",
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-06-08T00:00:00.000Z"),
        graceEndsAt: new Date("2026-06-11T00:00:00.000Z"),
        reminderMilestonesSent: [
          "EXPIRING_SOON",
          "GRACE_STARTED",
          "SOFT_LOCKED",
        ],
      },
    });

    assert.equal(await service.getEffectiveStatus(operator.id), "SOFT_LOCKED");

    const checkout = await service.initiateCheckout(
      operator.id,
      "owner@locked.isp"
    );
    assert.equal(checkout.amount, 8000);
    assert.equal(checkout.periodDays, 30);
    assert.equal(checkout.reference, "plat_ref_123");
    assert.equal(
      checkout.authorizationUrl,
      "https://checkout.bachs.io/plat_ref_123"
    );

    const webhookPayload = JSON.stringify({
      event: "collection.succeeded",
      data: {
        checkout_id: "plat_ref_123",
        status: "PAID",
        amount: "8000.00",
      },
    });

    await assert.rejects(
      () =>
        service.handlePlatformWebhook(webhookPayload, "bad_sig", "1700000000"),
      /Invalid webhook signature/
    );

    const firstResult = await service.handlePlatformWebhook(
      webhookPayload,
      "valid_sig",
      "1700000000"
    );
    assert.equal(firstResult.alreadyProcessed, false);
    assert.equal(await service.getEffectiveStatus(operator.id), "ACTIVE");

    const updatedOp = await prisma.operator.findUnique({
      where: { id: operator.id },
    });
    assert.equal(updatedOp?.subscriptionStatus, "ACTIVE");
    assert.equal(updatedOp?.graceEndsAt, null);
    assert.deepEqual(updatedOp?.reminderMilestonesSent, []);
    assert.equal(
      updatedOp?.subscriptionExpiresAt?.toISOString(),
      "2026-07-15T00:00:00.000Z"
    );

    const secondResult = await service.handlePlatformWebhook(
      webhookPayload,
      "valid_sig",
      "1700000000"
    );
    assert.equal(secondResult.alreadyProcessed, true);
    const afterDup = await prisma.operator.findUnique({
      where: { id: operator.id },
    });
    assert.equal(
      afterDup?.subscriptionExpiresAt?.toISOString(),
      "2026-07-15T00:00:00.000Z"
    );

    const summary = await service.getBillingSummary(operator.id);
    assert.equal(summary.status, "ACTIVE");
    assert.equal(summary.maxRouters, 5);
    assert.equal(summary.routerCount, 0);
    assert.equal(summary.payments.length, 1);
    assert.equal(summary.payments[0].status, "COMPLETED");
  });

  test("runSubscriptionSweep transitions statuses and sends deduplicated Resend reminders", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-06T12:00:00.000Z");
    const sentEmails: Array<{ to: string; subject: string }> = [];
    const fakeEmailSender = {
      sendEmail: async (input: { to: string; subject: string }) => {
        sentEmails.push({ to: input.to, subject: input.subject });
      },
    };

    const service = new SubscriptionService(prisma, {
      clock,
      emailSender: fakeEmailSender,
    });

    const op = await prisma.operator.create({
      data: {
        name: "Sweep ISP",
        slug: "sweep-isp",
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date("2026-06-08T00:00:00.000Z"),
      },
    });
    await prisma.user.create({
      data: {
        operatorId: op.id,
        email: "owner@sweep.isp",
        phone: "+2348011112222",
        role: "OPERATOR",
        isActive: true,
      },
    });

    const exemptOp = await prisma.operator.create({
      data: {
        name: "Majal Exempt",
        slug: "majal-exempt",
        billingExempt: true,
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });
    await prisma.user.create({
      data: {
        operatorId: exemptOp.id,
        email: "exempt@majal.isp",
        phone: "+2348099998888",
        role: "OPERATOR",
        isActive: true,
      },
    });

    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, "owner@sweep.isp");

    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 1);

    clock.setIso("2026-06-09T00:00:00.000Z");
    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 2);
    const inGrace = await prisma.operator.findUnique({ where: { id: op.id } });
    assert.equal(inGrace?.subscriptionStatus, "GRACE");

    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 2);

    clock.setIso("2026-06-12T00:00:00.000Z");
    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 3);
    const locked = await prisma.operator.findUnique({ where: { id: op.id } });
    assert.equal(locked?.subscriptionStatus, "SOFT_LOCKED");

    await service.runSubscriptionSweep();
    assert.equal(sentEmails.length, 3);
  });

  test("createPlatformBillingGateway redirects 8000 NGN subscription checkouts to /admin/settings?tab=billing instead of root captive portal", async () => {
    const prisma = createMockPrisma();
    const capturedBodies: Array<Record<string, any>> = [];
    const fetchFn: typeof fetch = async (_input, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          checkout_id: "chk_sub_8000",
          checkout_url: "https://checkout.bachs.io/chk_sub_8000",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const platformGateway = createPlatformBillingGateway({
      apiKey: "sk_sandbox_platform_key",
      webhookSecret: "whsec_platform",
      frontendUrl: "https://isp.majalhq.com/",
      fetchFn,
      clock: () => 1_700_000_000_000,
    });

    assert.ok(platformGateway);
    const service = new SubscriptionService(prisma, { platformGateway });
    const op = await prisma.operator.create({
      data: {
        name: "Redirect ISP",
        slug: "redirect-isp",
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });

    await service.initiateCheckout(op.id, "owner@redirect.isp");

    assert.equal(capturedBodies.length, 1);
    assert.equal(capturedBodies[0].pricing.amount, "8000.00");
    assert.equal(
      capturedBodies[0].success_url,
      "https://isp.majalhq.com/admin/settings?tab=billing"
    );
    assert.equal(
      capturedBodies[0].cancel_url,
      "https://isp.majalhq.com/admin/settings?tab=billing&payment_cancelled=true"
    );

    const customGateway = createPlatformBillingGateway({
      apiKey: "sk_sandbox_platform_key",
      frontendUrl: "https://isp.majalhq.com",
      successUrl: "https://isp.majalhq.com/admin/custom-done",
      cancelUrl: "https://isp.majalhq.com/admin/custom-cancelled",
      fetchFn,
      clock: () => 1_700_000_000_000,
    });
    assert.ok(customGateway);
    const customService = new SubscriptionService(prisma, {
      platformGateway: customGateway,
    });
    await customService.initiateCheckout(op.id, "owner@redirect.isp");

    assert.equal(
      capturedBodies[1].success_url,
      "https://isp.majalhq.com/admin/custom-done"
    );
    assert.equal(
      capturedBodies[1].cancel_url,
      "https://isp.majalhq.com/admin/custom-cancelled"
    );

    const localGateway = createPlatformBillingGateway({
      apiKey: "sk_sandbox_platform_key",
      frontendUrl: "http://localhost:5173",
      fetchFn,
      clock: () => 1_700_000_000_000,
    });
    assert.ok(localGateway);
    const localService = new SubscriptionService(prisma, {
      platformGateway: localGateway,
    });
    await localService.initiateCheckout(op.id, "owner@redirect.isp");

    assert.equal(capturedBodies[2].success_url, undefined);
    assert.equal(capturedBodies[2].cancel_url, undefined);
  });

  test("getBillingSummary auto-verifies PENDING subscription payments and unlocks SOFT_LOCKED operator when Bachs confirms PAID", async () => {
    const prisma = createMockPrisma();
    const clock = makeClock("2026-06-15T00:00:00.000Z");
    let verifyStatus: string = "PAID";

    const fakeGateway = {
      initiateTransaction: async (params: any) => ({
        reference: "chk_auto_8000",
        access_code: "ac_auto_8000",
        authorization_url: "https://checkout.bachs.io/chk_auto_8000",
        metadata: params.metadata,
      }),
      verifyTransaction: async () => {
        if (verifyStatus === "THROW") {
          throw new Error("Bachs timeout");
        }
        return { status: verifyStatus, amount: 8000 };
      },
      verifyWebhookSignature: () => true,
    };

    const service = new SubscriptionService(prisma, {
      clock,
      platformGateway: fakeGateway,
    });

    const op = await prisma.operator.create({
      data: {
        name: "Auto Verify ISP",
        slug: "auto-verify-isp",
        subscriptionStatus: "SOFT_LOCKED",
        trialEndsAt: new Date("2026-06-01T00:00:00.000Z"),
      },
    });

    await service.initiateCheckout(op.id, "owner@autoverify.isp");

    verifyStatus = "THROW";
    const stillLocked = await service.getBillingSummary(op.id);
    assert.equal(stillLocked.status, "SOFT_LOCKED");
    assert.equal(stillLocked.payments[0].status, "PENDING");

    verifyStatus = "PAID";
    const unlocked = await service.getBillingSummary(op.id);
    assert.equal(unlocked.status, "ACTIVE");
    assert.equal(unlocked.payments[0].status, "COMPLETED");
    assert.equal(
      unlocked.subscriptionExpiresAt?.toISOString(),
      "2026-07-15T00:00:00.000Z"
    );
  });
});
