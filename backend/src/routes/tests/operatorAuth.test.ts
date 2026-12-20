import { describe, test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import jwt from "jsonwebtoken";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { FakeEmailSender } from "../../test-utils/fakeEmailSender";
import { UserAuthService } from "../../services/userAuthService";
import { createAuthRouter } from "../auth";

describe("Operator Signup & Password Reset - Integration Tests", () => {
  const TEST_SECRET = "operator_auth_test_secret";
  let prisma: MockPrismaClient;
  let emailSender: FakeEmailSender;
  let server: http.Server;
  let baseUrl: string;

  let nowRef: { value: Date };

  function setup() {
    const mockPrisma = createMockPrisma();
    const mailer = new FakeEmailSender();
    const ref = { value: new Date("2026-06-01T12:00:00.000Z") };
    const authSvc = new UserAuthService(mockPrisma, undefined, {
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: "7d",
      emailSender: mailer,
      frontendUrl: "https://isp.majalhq.com",
      now: () => ref.value,
    });
    const app = express();
    app.use(express.json());
    app.use("/api/auth", createAuthRouter({ userAuthService: authSvc }));
    return {
      prisma: mockPrisma,
      emailSender: mailer,
      nowRef: ref,
      userAuthService: authSvc,
      app,
    };
  }

  before(async () => {
    const ctx = setup();
    prisma = ctx.prisma;
    emailSender = ctx.emailSender;
    nowRef = ctx.nowRef;

    server = http.createServer(ctx.app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api`;
  });

  beforeEach(() => {
    prisma._reset();
    emailSender.clear();
    nowRef.value = new Date("2026-06-01T12:00:00.000Z");
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect();
  });

  describe("POST /api/auth/operator/signup", () => {
    test("returns 400 for invalid input fields", async () => {
      const res = await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: "",
          email: "bad-email",
          phone: "",
          password: "123",
        }),
      });

      assert.equal(res.status, 400);
      const body = (await res.json()) as any;
      assert.equal(body.success, false);
      assert.ok(Array.isArray(body.errors));
    });

    test("creates operator with 7-day trial, unique slug, OPERATOR user, and returns JWT", async () => {
      const res = await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: "Campus WiFi Hub",
          email: "Owner@CampusWiFi.ng",
          phone: "+2348012345678",
          password: "securePassword123",
        }),
      });

      assert.equal(res.status, 201);
      const body = (await res.json()) as any;
      assert.equal(body.success, true);
      assert.equal(body.data.user.email, "owner@campuswifi.ng");
      assert.equal(body.data.user.role, "OPERATOR");
      assert.ok(body.data.user.operatorId);
      assert.equal(body.data.user.operatorName, "Campus WiFi Hub");
      assert.equal(body.data.operator.name, "Campus WiFi Hub");
      assert.equal(body.data.operator.slug, "campus-wifi-hub");
      assert.equal(body.data.operator.subscriptionStatus, "TRIAL");
      assert.equal(
        new Date(body.data.operator.trialEndsAt).toISOString(),
        "2026-06-08T12:00:00.000Z"
      );

      const decoded = jwt.verify(
        body.data.token,
        TEST_SECRET
      ) as jwt.JwtPayload;
      assert.equal(decoded.userId, body.data.user.id);
      assert.equal(decoded.role, "OPERATOR");
      assert.equal(decoded.operatorId, body.data.operator.id);
    });

    test("handles slug collisions cleanly by appending numeric suffixes", async () => {
      const signup = (email: string) =>
        fetch(`${baseUrl}/auth/operator/signup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessName: "Green Hostel Net",
            email,
            phone: "+2348011111111",
            password: "password123",
          }),
        });

      const res1 = await signup("one@green.ng");
      const res2 = await signup("two@green.ng");
      const res3 = await signup("three@green.ng");

      assert.equal(res1.status, 201);
      assert.equal(res2.status, 201);
      assert.equal(res3.status, 201);

      const b1 = (await res1.json()) as any;
      const b2 = (await res2.json()) as any;
      const b3 = (await res3.json()) as any;

      assert.equal(b1.data.operator.slug, "green-hostel-net");
      assert.equal(b2.data.operator.slug, "green-hostel-net-2");
      assert.equal(b3.data.operator.slug, "green-hostel-net-3");
    });

    test("returns 409 when email is already registered", async () => {
      const payload = {
        businessName: "Alpha Net",
        email: "dup@alpha.ng",
        phone: "+2348022222222",
        password: "password123",
      };

      const first = await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(first.status, 201);

      const second = await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, businessName: "Beta Net" }),
      });
      assert.equal(second.status, 409);
      const body = (await second.json()) as any;
      assert.equal(body.success, false);
    });
  });

  describe("Password Reset Lifecycle", () => {
    test("forgot-password returns 200 without sending email for unknown address", async () => {
      const res = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "nobody@majalhq.com" }),
      });

      assert.equal(res.status, 200);
      assert.equal(emailSender.sentEmails.length, 0);
    });

    test("forgot-password dispatches single-use hashed token and reset-password updates password", async () => {
      await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: "Reset ISP",
          email: "reset@isp.ng",
          phone: "+2348033333333",
          password: "oldPassword123",
        }),
      });

      const forgotRes = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "reset@isp.ng" }),
      });

      assert.equal(forgotRes.status, 200);
      assert.equal(emailSender.sentEmails.length, 1);
      const sent = emailSender.sentEmails[0];
      assert.equal(sent.to, "reset@isp.ng");

      const match = sent.html.match(
        /https:\/\/isp\.majalhq\.com\/reset-password\?token=([a-f0-9]+)/
      );
      assert.ok(match, "Reset link should contain raw hex token");
      const rawToken = match[1];

      const resetRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: rawToken,
          password: "newPassword456",
        }),
      });

      assert.equal(resetRes.status, 200);

      const oldLoginRes = await fetch(`${baseUrl}/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "reset@isp.ng",
          password: "oldPassword123",
        }),
      });
      assert.equal(oldLoginRes.status, 401);

      const newLoginRes = await fetch(`${baseUrl}/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "reset@isp.ng",
          password: "newPassword456",
        }),
      });
      assert.equal(newLoginRes.status, 200);

      const reuseRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: rawToken,
          password: "anotherPassword789",
        }),
      });
      assert.equal(reuseRes.status, 400);
    });

    test("reset-password rejects expired tokens with 400", async () => {
      await fetch(`${baseUrl}/auth/operator/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: "Expiry ISP",
          email: "expiry@isp.ng",
          phone: "+2348044444444",
          password: "oldPassword123",
        }),
      });

      await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "expiry@isp.ng" }),
      });

      const rawToken =
        emailSender.sentEmails[0].html.match(/token=([a-f0-9]+)/)![1];
      nowRef.value = new Date("2026-06-01T14:00:00.000Z");

      const resetRes = await fetch(`${baseUrl}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: rawToken,
          password: "newPassword456",
        }),
      });

      assert.equal(resetRes.status, 400);
    });
  });
});
