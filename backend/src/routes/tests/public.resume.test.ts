import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { createPublicRouter } from "../public";
import { SessionService } from "../../services/sessionService";
import { FakeHotspot } from "../../services/hotspotClient";

describe("Public Session Resume Route - POST /api/public/session/resume", () => {
  let prisma: MockPrismaClient;
  let fakeHotspot: FakeHotspot;
  let server: http.Server;
  let baseUrl: string;
  let operatorId: string;
  let routerId: string;
  let otherRouterId: string;
  let planId: string;

  before(async () => {
    prisma = createMockPrisma();
    fakeHotspot = new FakeHotspot();
    const sessionService = new SessionService(prisma, () => fakeHotspot);
    const app = express();
    app.use(express.json());
    app.use("/api/public", createPublicRouter({ prisma, sessionService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}/api/public`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    fakeHotspot.reset();
    await prisma.session.deleteMany();
    await prisma.plan.deleteMany();
    await prisma.router.deleteMany();
    await prisma.user.deleteMany();
    await prisma.operator.deleteMany();

    const op = await prisma.operator.create({
      data: { name: "Resume Op", slug: `resume-op-${Date.now()}` },
    });
    operatorId = op.id;

    const router = await prisma.router.create({
      data: {
        operatorId,
        name: "Main Router",
        location: "Lobby",
        host: "10.250.0.10",
        port: 8728,
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    routerId = router.id;

    const otherRouter = await prisma.router.create({
      data: {
        operatorId,
        name: "Other Router",
        location: "Annex",
        host: "10.250.0.11",
        port: 8728,
        username: "admin",
        password: "secret",
        isActive: true,
      },
    });
    otherRouterId = otherRouter.id;

    const plan = await prisma.plan.create({
      data: {
        operatorId,
        routerId,
        name: "2 Hour Pass",
        price: 100,
        duration: 2,
        speedLimit: "10Mbps",
        dataLimit: "Unlimited",
        isActive: true,
      },
    });
    planId = plan.id;
  });

  test("validates routerId and macAddress", async () => {
    const missingRouter = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ macAddress: "aa:bb:cc:dd:ee:ff" }),
    });
    assert.equal(missingRouter.status, 400);

    const invalidMac = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ routerId, macAddress: "not-a-mac" }),
    });
    assert.equal(invalidMac.status, 400);
  });

  test("returns 400 when routerId is whitespace-only", async () => {
    const whitespaceRouter = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routerId: "   ",
        macAddress: "aa:bb:cc:dd:ee:ff",
      }),
    });
    assert.equal(whitespaceRouter.status, 400);
  });

  test("resumes an active paid session on matching routerId, logs in at ipAddress, and omits sessionToken", async () => {
    const user = await prisma.user.create({
      data: { operatorId, phone: "+254700000001" },
    });
    const startTime = new Date(Date.now() - 10 * 60_000);
    const endTime = new Date(Date.now() + 110 * 60_000);
    const created = await prisma.session.create({
      data: {
        operatorId,
        userId: user.id,
        planId,
        routerId,
        macAddress: "aa:bb:cc:dd:ee:ff",
        ipAddress: "10.5.50.10",
        sessionToken: "secret-tok-123",
        status: "ACTIVE",
        isTrial: false,
        startTime,
        endTime,
      },
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "AA-BB-CC-DD-EE-FF",
        routerId,
        ipAddress: "10.5.50.10",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.data.active, true);
    assert.equal(body.data.session.id, created.id);
    assert.equal(body.data.session.kind, "paid");
    assert.equal(body.data.session.planName, "2 Hour Pass");
    assert.equal(body.data.session.routerId, routerId);
    assert.equal(
      new Date(body.data.session.startTime).toISOString(),
      startTime.toISOString()
    );
    assert.equal(
      new Date(body.data.session.endTime).toISOString(),
      endTime.toISOString()
    );
    assert.equal("sessionToken" in body.data.session, false);

    const activeSessions = Array.from(fakeHotspot.activeSessions.values());
    assert.equal(activeSessions.length, 1);
    assert.equal(activeSessions[0].username, "AA:BB:CC:DD:EE:FF");
    assert.equal(activeSessions[0].ipAddress, "10.5.50.10");
    assert.equal(activeSessions[0].macAddress, "aa:bb:cc:dd:ee:ff");
  });

  test("resumes an active free trial session with kind trial", async () => {
    const startTime = new Date(Date.now() - 2 * 60_000);
    const endTime = new Date(Date.now() + 8 * 60_000);
    const trialSession = await prisma.session.create({
      data: {
        operatorId,
        routerId,
        macAddress: "11:22:33:44:55:66",
        ipAddress: "10.5.50.20",
        sessionToken: "trial-tok-1",
        status: "ACTIVE",
        isTrial: true,
        startTime,
        endTime,
      },
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "11:22:33:44:55:66",
        routerId,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.data.active, true);
    assert.equal(body.data.session.id, trialSession.id);
    assert.equal(body.data.session.kind, "trial");
    assert.equal(body.data.session.planName, "10-Minute Free Trial");
    assert.equal("sessionToken" in body.data.session, false);
  });

  test("ignores sessions belonging to other routers and returns active false", async () => {
    await prisma.session.create({
      data: {
        operatorId,
        planId,
        routerId: otherRouterId,
        macAddress: "aa:bb:cc:dd:ee:ff",
        sessionToken: "other-router-tok",
        status: "ACTIVE",
        isTrial: false,
        startTime: new Date(Date.now() - 60_000),
        endTime: new Date(Date.now() + 60 * 60_000),
      },
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId,
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.deepEqual(body.data, { active: false });
  });

  test("terminates expired session (endTime <= now) and returns active false", async () => {
    const expired = await prisma.session.create({
      data: {
        operatorId,
        planId,
        routerId,
        macAddress: "aa:bb:cc:dd:ee:ff",
        sessionToken: "expired-tok",
        status: "ACTIVE",
        isTrial: false,
        startTime: new Date(Date.now() - 120 * 60_000),
        endTime: new Date(Date.now() - 1_000),
      },
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId,
        ipAddress: "10.5.50.30",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.deepEqual(body.data, { active: false });

    const updated = await prisma.session.findUnique({
      where: { id: expired.id },
    });
    assert.equal(updated?.status, "TERMINATED");
    assert.equal(fakeHotspot.activeSessions.size, 0);
  });

  test("disconnects stale hotspot entry and updates Session.ipAddress when IP changes", async () => {
    const session = await prisma.session.create({
      data: {
        operatorId,
        planId,
        routerId,
        macAddress: "aa:bb:cc:dd:ee:ff",
        ipAddress: "10.5.50.10",
        sessionToken: "roam-ip-tok",
        status: "ACTIVE",
        isTrial: false,
        startTime: new Date(Date.now() - 5 * 60_000),
        endTime: new Date(Date.now() + 55 * 60_000),
      },
    });

    fakeHotspot.seedActiveSession({
      sessionId: "*stale-1",
      username: "AA:BB:CC:DD:EE:FF",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:ff",
      bytesIn: 100,
      bytesOut: 200,
      uptime: "5m",
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId,
        ipAddress: "10.5.50.99",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.data.active, true);

    assert.equal(fakeHotspot.activeSessions.has("*stale-1"), false);
    const activeSessions = Array.from(fakeHotspot.activeSessions.values());
    assert.equal(activeSessions.length, 1);
    assert.equal(activeSessions[0].username, "AA:BB:CC:DD:EE:FF");
    assert.equal(activeSessions[0].ipAddress, "10.5.50.99");

    const updated = await prisma.session.findUnique({
      where: { id: session.id },
    });
    assert.equal(updated?.ipAddress, "10.5.50.99");
  });

  test("succeeds even when the operator is in SOFT_LOCKED subscription status", async () => {
    await prisma.operator.update({
      where: { id: operatorId },
      data: { subscriptionStatus: "SOFT_LOCKED" },
    });

    const session = await prisma.session.create({
      data: {
        operatorId,
        planId,
        routerId,
        macAddress: "aa:bb:cc:dd:ee:ff",
        ipAddress: "10.5.50.10",
        sessionToken: "soft-lock-tok",
        status: "ACTIVE",
        isTrial: false,
        startTime: new Date(Date.now() - 5 * 60_000),
        endTime: new Date(Date.now() + 55 * 60_000),
      },
    });

    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId,
        ipAddress: "10.5.50.10",
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.data.active, true);
    assert.equal(body.data.session.id, session.id);
  });

  test("returns 400 when ipAddress is not a string", async () => {
    const res = await fetch(`${baseUrl}/session/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        macAddress: "aa:bb:cc:dd:ee:ff",
        routerId,
        ipAddress: 12345,
      }),
    });

    assert.equal(res.status, 400);
  });
});
