import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import express from "express";
import jwt from "jsonwebtoken";
import {
  createMockPrisma,
  MockPrismaClient,
} from "../../test-utils/mockPrisma";
import { createAdminRouter } from "../admin";
import { FakeWireguard, WireguardClient } from "../../services/wireguardClient";
import { UserAuthService } from "../../services/userAuthService";

const JWT_SECRET = "test_jwt_secret_for_health_tests";

interface SetupOptions {
  prisma?: MockPrismaClient | Record<string, unknown>;
  wireguard?: WireguardClient;
  bachsConfigured?: boolean;
}

describe("Admin Health Endpoint (GET /api/admin/health)", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers
        .splice(0)
        .map(
          (server) =>
            new Promise<void>((resolve) => server.close(() => resolve()))
        )
    );
  });

  async function setup(options: SetupOptions = {}) {
    const mockPrisma = createMockPrisma();
    const prisma = (options.prisma ?? mockPrisma) as any;
    const wireguard = options.wireguard ?? new FakeWireguard();
    const userAuthService = new UserAuthService(mockPrisma as any, undefined, {
      jwtSecret: JWT_SECRET,
    });
    const app = express();
    app.use(express.json());
    app.use(
      "/api/admin",
      createAdminRouter({
        prisma,
        wireguard,
        bachsConfigured: options.bachsConfigured ?? true,
        userAuthService,
      })
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    servers.push(server);
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin`;
    const adminUser = await mockPrisma.user.create({
      data: { phone: "+254700111222", role: "PLATFORM_ADMIN", isActive: true },
    });
    const customerUser = await mockPrisma.user.create({
      data: { phone: "+254711333444", role: "CUSTOMER", isActive: true },
    });
    return {
      baseUrl,
      adminToken: jwt.sign({ userId: adminUser.id }, JWT_SECRET),
      customerToken: jwt.sign({ userId: customerUser.id }, JWT_SECRET),
    };
  }

  test("rejects unauthenticated requests with 401", async () => {
    const { baseUrl } = await setup();
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 401);
  });

  test("rejects non-admin users with 403", async () => {
    const { baseUrl, customerToken } = await setup();
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(res.status, 403);
  });

  test("returns healthy status for postgres, bachs, and wireguard when all dependencies succeed", async () => {
    const { baseUrl, adminToken } = await setup({ bachsConfigured: true });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: { status: "ok", message: "Connected" },
      bachs: { status: "ok", message: "Configured" },
      wireguard: { status: "ok", message: "Interface active" },
    });
  });

  test("returns bachs error when bachsConfigured is false while other checks remain healthy", async () => {
    const { baseUrl, adminToken } = await setup({ bachsConfigured: false });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: { status: "ok", message: "Connected" },
      bachs: { status: "error", message: "BACHS_API_KEY is not set" },
      wireguard: { status: "ok", message: "Interface active" },
    });
  });

  test("returns postgres error when database query fails", async () => {
    const failingPrisma = {
      $queryRaw: async () => {
        throw new Error("Connection refused by postgres:5432");
      },
    };
    const { baseUrl, adminToken } = await setup({ prisma: failingPrisma });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: {
        status: "error",
        message: "Connection refused by postgres:5432",
      },
      bachs: { status: "ok", message: "Configured" },
      wireguard: { status: "ok", message: "Interface active" },
    });
  });

  test("returns wireguard error when FakeWireguard reports an unhealthy interface", async () => {
    const wireguard = new FakeWireguard();
    wireguard.setHealth({ status: "error", message: "wg: command not found" });
    const { baseUrl, adminToken } = await setup({ wireguard });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: { status: "ok", message: "Connected" },
      bachs: { status: "ok", message: "Configured" },
      wireguard: { status: "error", message: "wg: command not found" },
    });
  });

  test("returns wireguard error when WireguardClient checkHealth rejects", async () => {
    const wireguard = new FakeWireguard();
    wireguard.checkHealth = async () => {
      throw new Error("Unexpected WireGuard failure");
    };
    const { baseUrl, adminToken } = await setup({ wireguard });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: { status: "ok", message: "Connected" },
      bachs: { status: "ok", message: "Configured" },
      wireguard: { status: "error", message: "Unexpected WireGuard failure" },
    });
  });

  test("returns 500 with postgres.message fallback and bachs when health check throws unexpectedly", async (t) => {
    const { baseUrl, adminToken } = await setup({ bachsConfigured: false });
    const origAll = Promise.all.bind(Promise);
    let rejected = false;
    t.mock.method(Promise, "all", (values: Iterable<unknown>) => {
      const arr = Array.from(values);
      if (
        !rejected &&
        arr.length === 2 &&
        new Error().stack?.includes("admin.ts")
      ) {
        rejected = true;
        return Promise.reject({});
      }
      return origAll(arr);
    });
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.deepEqual(body, {
      postgres: { status: "error", message: "Database check failed" },
      bachs: { status: "error", message: "BACHS_API_KEY is not set" },
      wireguard: { status: "error", message: "WireGuard check failed" },
    });
  });
});
