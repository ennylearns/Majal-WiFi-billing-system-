-- CreateTable: operators
CREATE TABLE IF NOT EXISTS "operators" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "supportPhone" TEXT,
    "logoUrl" TEXT,
    "freeTrialEnabled" BOOLEAN NOT NULL DEFAULT true,
    "freeTrialDurationMinutes" INTEGER NOT NULL DEFAULT 10,
    "maxRouters" INTEGER NOT NULL DEFAULT 5,
    "billingExempt" BOOLEAN NOT NULL DEFAULT false,
    "subscriptionStatus" TEXT NOT NULL DEFAULT 'TRIAL',
    "trialEndsAt" TIMESTAMP(3),
    "subscriptionExpiresAt" TIMESTAMP(3),
    "graceEndsAt" TIMESTAMP(3),
    "reminderMilestonesSent" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "activePaymentProvider" TEXT,
    "encryptedPaymentConfig" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operators_pkey" PRIMARY KEY ("id")
);

-- CreateTable: subscription_payments
CREATE TABLE IF NOT EXISTS "subscription_payments" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "providerReference" TEXT,
    "checkoutUrl" TEXT,
    "periodDays" INTEGER NOT NULL DEFAULT 30,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: password_reset_tokens
CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- Add nullable operatorId columns first for backfill
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "operatorId" TEXT;
ALTER TABLE "routers" ADD COLUMN IF NOT EXISTS "operatorId" TEXT;
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "operatorId" TEXT;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "operatorId" TEXT;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "operatorId" TEXT;

-- Idempotent Tenant #1 (MAJAL ISP) creation, backfill, and admin promotion
DO $$
DECLARE
    v_majal_operator_id TEXT;
BEGIN
    SELECT "id" INTO v_majal_operator_id FROM "operators" WHERE "slug" = 'majal' LIMIT 1;

    IF v_majal_operator_id IS NULL THEN
        v_majal_operator_id := gen_random_uuid()::TEXT;
        INSERT INTO "operators" (
            "id",
            "name",
            "slug",
            "freeTrialEnabled",
            "freeTrialDurationMinutes",
            "maxRouters",
            "billingExempt",
            "subscriptionStatus",
            "reminderMilestonesSent",
            "createdAt",
            "updatedAt"
        ) VALUES (
            v_majal_operator_id,
            'MAJAL ISP',
            'majal',
            true,
            10,
            5,
            true,
            'ACTIVE',
            ARRAY[]::TEXT[],
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
        );
    END IF;

    UPDATE "routers" SET "operatorId" = v_majal_operator_id WHERE "operatorId" IS NULL;
    UPDATE "plans" SET "operatorId" = v_majal_operator_id WHERE "operatorId" IS NULL;
    UPDATE "sessions" SET "operatorId" = v_majal_operator_id WHERE "operatorId" IS NULL;
    UPDATE "payments" SET "operatorId" = v_majal_operator_id WHERE "operatorId" IS NULL;

    UPDATE "users"
    SET "role" = 'PLATFORM_ADMIN',
        "operatorId" = NULL
    WHERE "role" IN ('ADMIN', 'SUPER_ADMIN');

    UPDATE "users"
    SET "operatorId" = v_majal_operator_id
    WHERE "role" <> 'PLATFORM_ADMIN' AND "operatorId" IS NULL;
END $$;

-- Enforce NOT NULL on tenant-owned tables
ALTER TABLE "routers" ALTER COLUMN "operatorId" SET NOT NULL;
ALTER TABLE "plans" ALTER COLUMN "operatorId" SET NOT NULL;
ALTER TABLE "sessions" ALTER COLUMN "operatorId" SET NOT NULL;
ALTER TABLE "payments" ALTER COLUMN "operatorId" SET NOT NULL;

-- Replace global phone unique index with per-operator composite unique index
DROP INDEX IF EXISTS "users_phone_key";

CREATE UNIQUE INDEX IF NOT EXISTS "operators_slug_key" ON "operators"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_payments_providerReference_key" ON "subscription_payments"("providerReference");
CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_tokenHash_key" ON "password_reset_tokens"("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "users_operatorId_phone_key" ON "users"("operatorId", "phone");

CREATE INDEX IF NOT EXISTS "subscription_payments_operatorId_idx" ON "subscription_payments"("operatorId");
CREATE INDEX IF NOT EXISTS "password_reset_tokens_userId_idx" ON "password_reset_tokens"("userId");
CREATE INDEX IF NOT EXISTS "users_operatorId_idx" ON "users"("operatorId");
CREATE INDEX IF NOT EXISTS "routers_operatorId_idx" ON "routers"("operatorId");
CREATE INDEX IF NOT EXISTS "plans_operatorId_idx" ON "plans"("operatorId");
CREATE INDEX IF NOT EXISTS "plans_operatorId_routerId_idx" ON "plans"("operatorId", "routerId");
CREATE INDEX IF NOT EXISTS "sessions_operatorId_idx" ON "sessions"("operatorId");
CREATE INDEX IF NOT EXISTS "sessions_operatorId_macAddress_startTime_idx" ON "sessions"("operatorId", "macAddress", "startTime");
CREATE INDEX IF NOT EXISTS "payments_operatorId_idx" ON "payments"("operatorId");
CREATE INDEX IF NOT EXISTS "payments_operatorId_status_createdAt_idx" ON "payments"("operatorId", "status", "createdAt");

-- Foreign keys (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_payments_operatorId_fkey') THEN
        ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'password_reset_tokens_userId_fkey') THEN
        ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_operatorId_fkey') THEN
        ALTER TABLE "users" ADD CONSTRAINT "users_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'routers_operatorId_fkey') THEN
        ALTER TABLE "routers" ADD CONSTRAINT "routers_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_operatorId_fkey') THEN
        ALTER TABLE "plans" ADD CONSTRAINT "plans_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_operatorId_fkey') THEN
        ALTER TABLE "sessions" ADD CONSTRAINT "sessions_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_operatorId_fkey') THEN
        ALTER TABLE "payments" ADD CONSTRAINT "payments_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "operators"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;
