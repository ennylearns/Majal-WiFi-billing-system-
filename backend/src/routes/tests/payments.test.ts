import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createMockPrisma, MockPrismaClient } from '../../test-utils/mockPrisma';
import { createPaymentsRouter } from '../payments';
import { createAdminRouter } from '../admin';
import { PaymentService, SessionServiceLike } from '../../services/paymentService';
import { BachsGateway } from '../../services/paymentGateway';

describe('Payment History & Admin Payment Queries - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let adminBaseUrl: string;

  let adminUser: any;
  let adminToken: string;

  let customer1: any;
  let customer1Token: string;

  let customer2: any;

  let testRouter: any;
  let plan1: any;
  let plan2: any;

  let payment1Customer1: any;
  let payment2Customer1: any;
  let payment1Customer2: any;
  let baseTime: number;

  const originalEnv = { ...process.env };
  const JWT_SECRET = 'test_jwt_secret_payments_issue_04';

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();
    const paymentService = new PaymentService(prisma);

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use('/api/payments', createPaymentsRouter({ prisma, paymentService }));
    app.use('/api/admin', createAdminRouter({ prisma, paymentService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    adminBaseUrl = `http://127.0.0.1:${port}/api/admin`;

    const operator = await prisma.operator.create({
      data: { name: 'Payments Test Op', slug: `pay-op-${Date.now()}` },
    });
    const testOperatorId = operator.id;

    adminUser = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254700${Math.floor(100000 + Math.random() * 900000)}`,
        role: 'OPERATOR',
        isActive: true,
      },
    });
    adminToken = jwt.sign({ userId: adminUser.id, role: 'OPERATOR', operatorId: testOperatorId }, JWT_SECRET);

    customer1 = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254711${Math.floor(100000 + Math.random() * 900000)}`,
        email: `cust1_${Date.now()}@example.com`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    customer1Token = jwt.sign({ userId: customer1.id, role: 'CUSTOMER', operatorId: testOperatorId }, JWT_SECRET);

    customer2 = await prisma.user.create({
      data: {
        operatorId: testOperatorId,
        phone: `+254722${Math.floor(100000 + Math.random() * 900000)}`,
        email: `cust2_${Date.now()}@example.com`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });

    testRouter = await prisma.router.create({
      data: {
        operatorId: testOperatorId,
        name: 'Payment Test Router',
        location: 'Zone 1',
        host: '192.168.88.10',
        port: 8728,
        username: 'admin',
        password: 'password123',
      },
    });

    plan1 = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: 'Speedy Hourly',
        description: '1 hour access',
        price: 50,
        duration: 60,
        dataLimit: '1GB',
        speedLimit: '5Mbps',
        routerId: testRouter.id,
      },
    });

    plan2 = await prisma.plan.create({
      data: {
        operatorId: testOperatorId,
        name: 'Speedy Daily',
        description: '24 hours access',
        price: 200,
        duration: 1440,
        dataLimit: '10GB',
        speedLimit: '10Mbps',
        routerId: testRouter.id,
      },
    });

    baseTime = Date.now() + 1_000_000;

    payment1Customer1 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer1.id,
        planId: plan1.id,
        amount: 50,
        status: 'PENDING',
        checkoutRequestId: `cr_c1_1_${Date.now()}`,
        paymentReference: `pr_c1_1_${Date.now()}`,
        paymentMethod: 'PAYSTACK',
        createdAt: new Date(baseTime + 10_000),
      },
    });

    payment1Customer2 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer2.id,
        planId: plan1.id,
        amount: 50,
        status: 'COMPLETED',
        checkoutRequestId: `cr_c2_1_${Date.now()}`,
        paymentReference: `pr_c2_1_${Date.now()}`,
        paymentMethod: 'PAYSTACK',
        createdAt: new Date(baseTime + 20_000),
      },
    });

    payment2Customer1 = await prisma.payment.create({
      data: {
        operatorId: testOperatorId,
        userId: customer1.id,
        planId: plan2.id,
        amount: 200,
        status: 'COMPLETED',
        checkoutRequestId: `cr_c1_2_${Date.now()}`,
        paymentReference: `pr_c1_2_${Date.now()}`,
        paymentMethod: 'PAYSTACK',
        createdAt: new Date(baseTime + 30_000),
      },
    });
  });

  after(async () => {
    process.env = originalEnv;
    await prisma.payment.deleteMany({
      where: {
        id: { in: [payment1Customer1.id, payment2Customer1.id, payment1Customer2.id] },
      },
    });
    await prisma.plan.deleteMany({
      where: { id: { in: [plan1.id, plan2.id] } },
    });
    await prisma.router.deleteMany({
      where: { id: testRouter.id },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [adminUser.id, customer1.id, customer2.id] } },
    });

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  test('GET /api/admin/payments rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${adminBaseUrl}/payments`);
    assert.equal(res.status, 401);
  });

  test('GET /api/admin/payments rejects customer accounts with 403', async () => {
    const res = await fetch(`${adminBaseUrl}/payments`, {
      headers: { Authorization: `Bearer ${customer1Token}` },
    });
    assert.equal(res.status, 403);
  });

  test('GET /api/admin/payments delegates to service and returns structured paginated response', async () => {
    const res = await fetch(`${adminBaseUrl}/payments`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.data.payments));
    assert.ok(body.data.pagination);
    assert.equal(typeof body.data.pagination.page, 'number');
    assert.equal(typeof body.data.pagination.limit, 'number');
    assert.equal(typeof body.data.pagination.total, 'number');
    assert.equal(typeof body.data.pagination.pages, 'number');

    assert.ok(body.totals || body.data.totals);
    const totals = body.totals || body.data.totals;
    assert.equal(typeof totals.revenue, 'number');
    assert.equal(typeof totals.count, 'number');
    assert.equal(typeof totals.pending, 'number');
    assert.equal(typeof totals.failed, 'number');
    assert.ok(totals.count >= 3);
  });

  test('GET /api/admin/payments supports pagination with page and limit parameters', async () => {
    const res = await fetch(`${adminBaseUrl}/payments?page=1&limit=1`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.payments.length, 1);
    assert.equal(body.data.pagination.page, 1);
    assert.equal(body.data.pagination.limit, 1);
    assert.ok(body.data.pagination.total >= 3);
  });

  test('GET /api/admin/payments filters by payment status', async () => {
    const resPending = await fetch(`${adminBaseUrl}/payments?status=PENDING`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resPending.status, 200);
    const bodyPending: any = await resPending.json();
    assert.ok(bodyPending.data.payments.some((p: any) => p.id === payment1Customer1.id));
    assert.ok(!bodyPending.data.payments.some((p: any) => p.id === payment2Customer1.id));

    const resCompleted = await fetch(`${adminBaseUrl}/payments?status=COMPLETED`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resCompleted.status, 200);
    const bodyCompleted: any = await resCompleted.json();
    assert.ok(bodyCompleted.data.payments.some((p: any) => p.id === payment2Customer1.id));
    assert.ok(!bodyCompleted.data.payments.some((p: any) => p.id === payment1Customer1.id));
  });

  test('GET /api/admin/payments filters by date range (startDate & endDate)', async () => {
    const startDate = new Date(baseTime + 25_000).toISOString();
    const endDate = new Date(baseTime + 35_000).toISOString();
    const res = await fetch(
      `${adminBaseUrl}/payments?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.ok(body.data.payments.some((p: any) => p.id === payment2Customer1.id));
    assert.ok(!body.data.payments.some((p: any) => p.id === payment1Customer1.id));
  });

  test('GET /api/admin/payments filters by customer search', async () => {
    const resEmail = await fetch(`${adminBaseUrl}/payments?search=${encodeURIComponent(customer1.email)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resEmail.status, 200);
    const bodyEmail: any = await resEmail.json();
    assert.ok(bodyEmail.data.payments.length > 0);
    assert.ok(bodyEmail.data.payments.every((p: any) => p.userId === customer1.id));

    const phoneSub = customer2.phone.slice(-5);
    const resPhone = await fetch(`${adminBaseUrl}/payments?search=${phoneSub}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resPhone.status, 200);
    const bodyPhone: any = await resPhone.json();
    assert.ok(bodyPhone.data.payments.length > 0);
    assert.ok(bodyPhone.data.payments.every((p: any) => p.userId === customer2.id));
  });
});

describe('POST /api/payments/webhook - Integration Tests', () => {
  let prisma: MockPrismaClient;
  let server: http.Server;
  let webhookBaseUrl: string;
  let customer: any;
  let testRouter: any;
  let plan: any;
  const createdPaymentIds: string[] = [];
  const webhookSecret = 'bachs_http_integration_secret';
  const JWT_SECRET = 'test_jwt_secret_webhook_route';
  const originalEnv = { ...process.env };

  let sessionCalls: any[] = [];

  function signBachs(rawBody: string, timestamp: string): string {
    return crypto
      .createHmac('sha256', webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
  }

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = JWT_SECRET;

    prisma = createMockPrisma();

    const gateway = new BachsGateway({
      apiKey: 'sk_sandbox_http_test',
      webhookSecret,
    });
    const fakeSessionService: SessionServiceLike = {
      async findActiveSessionForFulfillment({ userId, planId, macAddress }) {
        const orClauses: any[] = [{ userId, planId, status: 'ACTIVE' }];
        if (macAddress) {
          orClauses.push({ macAddress, planId, status: 'ACTIVE' });
        }
        return prisma.session.findFirst({
          where: { OR: orClauses },
          orderBy: { startTime: 'desc' },
        });
      },
      async fulfillPaidSession({ userId, planId, macAddress, phone, email }) {
        const existing = await this.findActiveSessionForFulfillment({ userId, planId, macAddress });
        if (existing) {
          return { session: existing, sessionToken: existing.sessionToken, outcome: 'reused' };
        }
        const sessionToken = crypto.randomBytes(16).toString('hex');
        sessionCalls.push({ userId, planId, sessionToken, macAddress, phone, email });
        const session = await prisma.session.create({
          data: {
            operatorId: plan.operatorId,
            userId,
            planId,
            macAddress: macAddress ?? null,
            sessionToken,
            phone,
            email,
            status: 'ACTIVE',
            startTime: new Date(),
            endTime: new Date(Date.now() + 60 * 60 * 1000),
          },
        });
        return { session, sessionToken, outcome: 'created' };
      },
    };
    const paymentService = new PaymentService(prisma, gateway, fakeSessionService);

    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          req.rawBody = buf;
        },
      })
    );
    app.use('/api/payments', createPaymentsRouter({ prisma, paymentService }));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, () => resolve()));
    const port = (server.address() as AddressInfo).port;
    webhookBaseUrl = `http://127.0.0.1:${port}/api/payments`;

    const op = await prisma.operator.create({
      data: { name: 'Webhook Op', slug: `wh-op-${Date.now()}` },
    });

    customer = await prisma.user.create({
      data: {
        operatorId: op.id,
        phone: `+254733${Math.floor(100000 + Math.random() * 900000)}`,
        email: `wh_cust_${Date.now()}@example.com`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });

    testRouter = await prisma.router.create({
      data: {
        operatorId: op.id,
        name: 'Webhook Test Router',
        location: 'Zone W',
        host: '192.168.88.20',
        port: 8728,
        username: 'admin',
        password: 'password123',
      },
    });

    plan = await prisma.plan.create({
      data: {
        operatorId: op.id,
        name: 'Webhook Plan',
        description: '1 hour',
        price: 100,
        duration: 60,
        dataLimit: '1GB',
        speedLimit: '5Mbps',
        routerId: testRouter.id,
      },
    });
  });

  after(async () => {
    process.env = originalEnv;
    await prisma.session.deleteMany({ where: { userId: customer.id } });
    if (createdPaymentIds.length > 0) {
      await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
    }
    await prisma.plan.deleteMany({ where: { id: plan.id } });
    await prisma.router.deleteMany({ where: { id: testRouter.id } });
    await prisma.user.deleteMany({ where: { id: customer.id } });

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  test('POST /api/payments/webhook rejects invalid signature and expired timestamp with 401', async () => {
    const rawBody = JSON.stringify({
      event: 'collection.succeeded',
      data: { checkout_id: 'chk_invalid_sig' },
    });
    const nowTs = String(Math.floor(Date.now() / 1000));

    const invalidRes = await fetch(`${webhookBaseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bachs-Signature': 'bad_signature',
        'X-Bachs-Timestamp': nowTs,
      },
      body: rawBody,
    });
    assert.equal(invalidRes.status, 401);

    const expiredTs = String(Math.floor(Date.now() / 1000) - 400);
    const expiredRes = await fetch(`${webhookBaseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bachs-Signature': signBachs(rawBody, expiredTs),
        'X-Bachs-Timestamp': expiredTs,
      },
      body: rawBody,
    });
    assert.equal(expiredRes.status, 401);
  });

  test('POST /api/payments/webhook fulfills once across dual-fired collection.succeeded and checkout.completed', async () => {
    sessionCalls = [];

    const payment = await prisma.payment.create({
      data: {
        operatorId: plan.operatorId,
        userId: customer.id,
        planId: plan.id,
        amount: 100,
        status: 'PENDING',
        checkoutRequestId: `chk_http_${Date.now()}`,
      },
    });
    createdPaymentIds.push(payment.id);

    const ts = String(Math.floor(Date.now() / 1000));
    const collectionBody = JSON.stringify({
      event: 'collection.succeeded',
      data: {
        checkout_id: payment.checkoutRequestId,
        metadata: { paymentId: payment.id },
      },
    });

    const res1 = await fetch(`${webhookBaseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bachs-Signature': signBachs(collectionBody, ts),
        'X-Bachs-Timestamp': ts,
      },
      body: collectionBody,
    });
    assert.equal(res1.status, 200);

    const checkoutBody = JSON.stringify({
      event: 'checkout.completed',
      data: {
        checkout_id: payment.checkoutRequestId,
        metadata: { paymentId: payment.id },
      },
    });

    const res2 = await fetch(`${webhookBaseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bachs-Signature-V2': signBachs(checkoutBody, ts),
        'X-Bachs-Timestamp': ts,
      },
      body: checkoutBody,
    });
    assert.equal(res2.status, 200);

    const updated = await prisma.payment.findUnique({ where: { id: payment.id } });
    assert.equal(updated?.status, 'COMPLETED');
    assert.equal(updated?.paymentReference, payment.checkoutRequestId);
    assert.equal(sessionCalls.length, 1);
  });

  test('end-to-end payment initiation, status polling fallback, and webhook fulfillment work offline in MOCK_SERVICES=true mode', async () => {
    await prisma.session.deleteMany({ where: { userId: customer.id } });
    sessionCalls = [];
    const prevMock = process.env.MOCK_SERVICES;
    process.env.MOCK_SERVICES = 'true';

    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url ?? '';
      if (!url.startsWith('http://127.0.0.1')) {
        throw new Error(`Unexpected external network call in mock mode: ${url}`);
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const initRes = await fetch(`${webhookBaseUrl}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: customer.phone,
          email: customer.email,
          planId: plan.id,
          amount: plan.price,
        }),
      });
      assert.equal(initRes.status, 200);
      const initJson: any = await initRes.json();
      assert.equal(initJson.success, true);
      assert.ok(initJson.data.reference.startsWith('chk_mock_'));
      assert.equal(initJson.data.access_code, initJson.data.reference);
      assert.ok(initJson.data.authorization_url);

      const createdPayment = await prisma.payment.findFirst({
        where: { checkoutRequestId: initJson.data.reference },
      });
      if (createdPayment) {
        createdPaymentIds.push(createdPayment.id);
      }

      const pollBefore = await fetch(`${webhookBaseUrl}/status/${initJson.data.reference}`);
      assert.equal(pollBefore.status, 200);
      const pollBeforeJson: any = await pollBefore.json();
      assert.equal(pollBeforeJson.data.status, 'pending');

      let pollAfterJson: any = null;
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const pollRes = await fetch(`${webhookBaseUrl}/status/${initJson.data.reference}`);
        assert.equal(pollRes.status, 200);
        pollAfterJson = await pollRes.json();
        if (pollAfterJson.data.status === 'completed') {
          break;
        }
      }

      assert.equal(pollAfterJson?.data?.status, 'completed');
      assert.ok(pollAfterJson?.data?.sessionToken);
      assert.equal(sessionCalls.length, 1);
    } finally {
      globalThis.fetch = realFetch;
      if (prevMock === undefined) {
        delete process.env.MOCK_SERVICES;
      } else {
        process.env.MOCK_SERVICES = prevMock;
      }
    }
  });
});
