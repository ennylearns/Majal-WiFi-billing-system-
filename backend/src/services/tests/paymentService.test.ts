import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PaymentService, SessionServiceLike } from '../paymentService';
import { BachsGateway, FakePaymentGateway } from '../paymentGateway';

function makeId(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
}

interface FakeUser {
  id: string;
  phone: string | null;
  email: string | null;
  role: string;
  isActive: boolean;
  firstName: string | null;
  lastName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface FakePlan {
  id: string;
  name: string;
  isActive: boolean;
  price: number;
  duration: number;
  dataLimit: string;
  speedLimit: string;
  routerId: string | null;
}

interface FakeSession {
  id: string;
  userId: string | null;
  planId: string | null;
  routerId: string | null;
  sessionToken: string;
  status: string;
  dataUsed: bigint;
  startTime: Date;
  endTime: Date | null;
  phone?: string | null;
  email?: string | null;
  isTrial?: boolean;
  wasTrial?: boolean;
  macAddress?: string | null;
}

interface FakePayment {
  id: string;
  userId: string;
  planId: string;
  amount: number;
  status: string;
  checkoutRequestId: string | null;
  paymentReference: string | null;
  paymentMethod: string;
  macAddress?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function makeFakePrisma(seed?: {
  plans?: FakePlan[];
  users?: FakeUser[];
  payments?: FakePayment[];
  sessions?: FakeSession[];
}) {
  const users: FakeUser[] = seed?.users ?? [];
  const plans: FakePlan[] = seed?.plans ?? [];
  const payments: FakePayment[] = seed?.payments ?? [];
  const sessions: FakeSession[] = seed?.sessions ?? [];

  const fakePrisma: any = {
    _users: users,
    _plans: plans,
    _payments: payments,
    _sessions: sessions,

    $transaction: async (fnOrArray: any) => {
      if (typeof fnOrArray === 'function') {
        return fnOrArray(fakePrisma);
      }
      return Promise.all(fnOrArray);
    },

    user: {
      findFirst: async (args: any) => {
        const orClauses: any[] = args?.where?.OR ?? [];
        return (
          users.find(u =>
            orClauses.some(clause => {
              if (clause.phone !== undefined) return u.phone === clause.phone;
              if (clause.email !== undefined) return u.email === clause.email;
              return false;
            })
          ) ?? null
        );
      },
      findUnique: async (args: any) => {
        return users.find(u => u.id === args.where.id) ?? null;
      },
      create: async (args: any) => {
        const u: FakeUser = {
          id: makeId(),
          phone: args.data.phone ?? null,
          email: args.data.email ?? null,
          role: args.data.role ?? 'CUSTOMER',
          isActive: true,
          firstName: args.data.firstName ?? null,
          lastName: args.data.lastName ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.push(u);
        return u;
      },
    },

    plan: {
      findUnique: async (args: any) => {
        return plans.find(p => p.id === args.where.id) ?? null;
      },
    },

    payment: {
      create: async (args: any) => {
        const p: FakePayment = {
          id: makeId(),
          userId: args.data.userId,
          planId: args.data.planId,
          amount: args.data.amount,
          status: args.data.status ?? 'PENDING',
          checkoutRequestId: args.data.checkoutRequestId ?? null,
          paymentReference: args.data.paymentReference ?? null,
          paymentMethod: args.data.paymentMethod ?? 'PAYSTACK',
          macAddress: args.data.macAddress ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        payments.push(p);
        return p;
      },
      update: async (args: any) => {
        const idx = payments.findIndex(p => p.id === args.where.id);
        if (idx === -1) throw new Error(`payment ${args.where.id} not found`);
        Object.assign(payments[idx], args.data, { updatedAt: new Date() });
        return payments[idx];
      },
      updateMany: async (args: any) => {
        let count = 0;
        for (const p of payments) {
          const matchId = args.where.id ? p.id === args.where.id : true;
          const matchStatus = args.where.status ? p.status === args.where.status : true;
          if (matchId && matchStatus) {
            Object.assign(p, args.data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
      findFirst: async (args: any) => {
        const match = payments.find(p => {
          const orClauses: any[] = args?.where?.OR ?? [];
          if (orClauses.length > 0) {
            return orClauses.some(clause => {
              if (clause.checkoutRequestId !== undefined)
                return p.checkoutRequestId === clause.checkoutRequestId;
              if (clause.paymentReference !== undefined)
                return p.paymentReference === clause.paymentReference;
              if (clause.id !== undefined)
                return p.id === clause.id;
              return false;
            });
          }
          if (args?.where?.id !== undefined && p.id !== args.where.id) return false;
          if (args?.where?.userId !== undefined && p.userId !== args.where.userId) return false;
          if (args?.where?.status !== undefined && p.status !== args.where.status) return false;
          if (args?.where?.checkoutRequestId !== undefined && p.checkoutRequestId !== args.where.checkoutRequestId) return false;
          if (args?.where?.paymentReference !== undefined && p.paymentReference !== args.where.paymentReference) return false;
          return true;
        });

        if (!match) return null;

        const result: any = { ...match };
        if (args?.include?.user) {
          result.user = users.find(u => u.id === match.userId) ?? null;
        }
        if (args?.include?.plan) {
          result.plan = plans.find(pl => pl.id === match.planId) ?? null;
        }
        return result;
      },
      findMany: async (args: any) => {
        let matches = payments.filter(p => {
          if (args?.where?.userId !== undefined && p.userId !== args.where.userId) return false;
          if (args?.where?.status !== undefined && p.status !== args.where.status) return false;
          if (args?.where?.createdAt) {
            if (args.where.createdAt.gte && p.createdAt < args.where.createdAt.gte) return false;
            if (args.where.createdAt.lte && p.createdAt > args.where.createdAt.lte) return false;
          }
          if (args?.where?.user) {
            const u = users.find(usr => usr.id === p.userId);
            if (!u) return false;
            if (args.where.user.OR) {
              const matched = args.where.user.OR.some((clause: any) => {
                if (clause.phone?.contains && !u.phone?.toLowerCase().includes(clause.phone.contains.toLowerCase())) return false;
                if (clause.email?.contains && !u.email?.toLowerCase().includes(clause.email.contains.toLowerCase())) return false;
                if (clause.firstName?.contains && !u.firstName?.toLowerCase().includes(clause.firstName.contains.toLowerCase())) return false;
                if (clause.lastName?.contains && !u.lastName?.toLowerCase().includes(clause.lastName.contains.toLowerCase())) return false;
                return true;
              });
              if (!matched) return false;
            }
          }
          return true;
        });

        if (args?.orderBy?.createdAt === 'desc') {
          matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        } else if (args?.orderBy?.createdAt === 'asc') {
          matches.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        }

        const skip = args?.skip ?? 0;
        const take = args?.take !== undefined ? args.take : matches.length;
        matches = matches.slice(skip, skip + take);

        return matches.map(match => {
          const result: any = { ...match };
          if (args?.include?.user) {
            const u = users.find(usr => usr.id === match.userId);
            if (args.include.user.select) {
              result.user = {};
              for (const key of Object.keys(args.include.user.select)) {
                if (args.include.user.select[key]) {
                  result.user[key] = (u as any)?.[key] ?? null;
                }
              }
            } else {
              result.user = u ?? null;
            }
          }
          if (args?.include?.plan) {
            const pl = plans.find(p => p.id === match.planId);
            if (args.include.plan.select) {
              result.plan = {};
              for (const key of Object.keys(args.include.plan.select)) {
                if (args.include.plan.select[key]) {
                  result.plan[key] = (pl as any)?.[key] ?? null;
                }
              }
            } else {
              result.plan = pl ?? null;
            }
          }
          return result;
        });
      },
      count: async (args: any) => {
        const matches = payments.filter(p => {
          if (args?.where?.userId !== undefined && p.userId !== args.where.userId) return false;
          if (args?.where?.status !== undefined && p.status !== args.where.status) return false;
          if (args?.where?.createdAt) {
            if (args.where.createdAt.gte && p.createdAt < args.where.createdAt.gte) return false;
            if (args.where.createdAt.lte && p.createdAt > args.where.createdAt.lte) return false;
          }
          if (args?.where?.user) {
            const u = users.find(usr => usr.id === p.userId);
            if (!u) return false;
            if (args.where.user.OR) {
              const matched = args.where.user.OR.some((clause: any) => {
                if (clause.phone?.contains && !u.phone?.toLowerCase().includes(clause.phone.contains.toLowerCase())) return false;
                if (clause.email?.contains && !u.email?.toLowerCase().includes(clause.email.contains.toLowerCase())) return false;
                if (clause.firstName?.contains && !u.firstName?.toLowerCase().includes(clause.firstName.contains.toLowerCase())) return false;
                if (clause.lastName?.contains && !u.lastName?.toLowerCase().includes(clause.lastName.contains.toLowerCase())) return false;
                return true;
              });
              if (!matched) return false;
            }
          }
          return true;
        });
        return matches.length;
      },
      aggregate: async (args: any) => {
        let matches = payments;
        if (args?.where?.status !== undefined) {
          matches = matches.filter(p => p.status === args.where.status);
        }
        if (args?.where?.userId !== undefined) {
          matches = matches.filter(p => p.userId === args.where.userId);
        }
        if (args?.where?.createdAt) {
          if (args.where.createdAt.gte) matches = matches.filter(p => p.createdAt >= args.where.createdAt.gte);
          if (args.where.createdAt.lte) matches = matches.filter(p => p.createdAt <= args.where.createdAt.lte);
        }
        let sumAmount: number | null = null;
        if (args?._sum?.amount) {
          sumAmount = matches.reduce((acc, p) => acc + (p.amount || 0), 0);
        }
        return {
          _sum: {
            amount: sumAmount,
          },
          _count: {
            id: matches.length,
          },
        };
      },
      findUnique: async (args: any) => {
        const match = payments.find(p => p.id === args.where.id);
        if (!match) return null;
        const result: any = { ...match };
        if (args?.include?.user) {
          result.user = users.find(u => u.id === match.userId) ?? null;
        }
        if (args?.include?.plan) {
          result.plan = plans.find(pl => pl.id === match.planId) ?? null;
        }
        return result;
      },
    },

    session: {
      findFirst: async (args: any) => {
        return sessions.find(s => {
          const orClauses: any[] = args?.where?.OR ?? [];
          if (orClauses.length > 0) {
            const matchesOr = orClauses.some(clause => {
              if (clause.userId !== undefined && s.userId !== clause.userId) return false;
              if (clause.planId !== undefined && s.planId !== clause.planId) return false;
              if (clause.macAddress !== undefined && s.macAddress !== clause.macAddress) return false;
              if (clause.status !== undefined && s.status !== clause.status) return false;
              return true;
            });
            if (!matchesOr) return false;
          }
          if (args?.where?.isTrial !== undefined && (s.isTrial ?? false) !== args.where.isTrial) return false;
          if (args?.where?.status && s.status !== args.where.status) return false;
          if (args?.where?.endTime?.gt && s.endTime && s.endTime <= args.where.endTime.gt) return false;
          if (args?.where?.userId && s.userId !== args.where.userId) return false;
          if (args?.where?.planId && s.planId !== args.where.planId) return false;
          if (args?.where?.sessionToken && s.sessionToken !== args.where.sessionToken) return false;
          return true;
        }) ?? null;
      },
      create: async (args: any) => {
        const s: FakeSession = {
          id: makeId(),
          userId: args.data.userId,
          planId: args.data.planId,
          routerId: args.data.routerId ?? null,
          sessionToken: args.data.sessionToken,
          status: args.data.status ?? 'ACTIVE',
          dataUsed: BigInt(0),
          startTime: new Date(),
          endTime: args.data.endTime ?? null,
        };
        sessions.push(s);
        return s;
      },
    },
  };

  return fakePrisma;
}

function activePlan(overrides?: Partial<FakePlan>): FakePlan {
  return {
    id: makeId(),
    name: 'Basic 1-Hour',
    isActive: true,
    price: 100,
    duration: 1,
    dataLimit: '1GB',
    speedLimit: '10Mbps',
    routerId: null,
    ...overrides,
  };
}

function existingUser(overrides?: Partial<FakeUser>): FakeUser {
  return {
    id: makeId(),
    phone: '+2348012345678',
    email: null,
    role: 'CUSTOMER',
    isActive: true,
    firstName: null,
    lastName: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('PaymentService.initiatePayment — successful initiation', () => {
  let gateway: FakePaymentGateway;
  let prisma: ReturnType<typeof makeFakePrisma>;
  let service: PaymentService;
  let plan: FakePlan;

  beforeEach(() => {
    plan = activePlan();
    gateway = new FakePaymentGateway({ referencePrefix: 'test_ref_' });
    prisma = makeFakePrisma({ plans: [plan] });
    service = new PaymentService(prisma as any, gateway);
  });

  test('returns reference and access_code from gateway', async () => {
    const result = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2348000000001',
    });

    assert.ok(result.reference, 'reference must be present');
    assert.ok(result.access_code, 'access_code must be present');
  });

  test('creates a pending payment record linked to the resolved customer', async () => {
    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2348000000002',
    });

    assert.equal(prisma._payments.length, 1);
    const payment = prisma._payments[0];
    assert.equal(payment.status, 'PENDING');
    assert.equal(payment.planId, plan.id);
    assert.equal(payment.amount, 100);
    assert.ok(payment.userId, 'payment must be linked to a user');
  });

  test('records the gateway reference on the payment record', async () => {
    const result = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2348000000003',
    });

    const payment = prisma._payments[0];
    assert.equal(payment.checkoutRequestId, result.reference);
  });

  test('passes plan amount and email to the gateway', async () => {
    await service.initiatePayment({
      planId: plan.id,
      amount: 250,
      email: 'buyer@example.com',
    });

    const last = gateway.getLastInitiatedPayment();
    assert.ok(last, 'gateway must have been called');
    assert.equal(last.amount, 250);
    assert.equal(last.email, 'buyer@example.com');
    assert.equal(last.planId, plan.id);
  });
});

describe('PaymentService.initiatePayment — guest resolution', () => {
  let gateway: FakePaymentGateway;
  let prisma: ReturnType<typeof makeFakePrisma>;
  let service: PaymentService;
  let plan: FakePlan;

  beforeEach(() => {
    plan = activePlan();
    gateway = new FakePaymentGateway();
    prisma = makeFakePrisma({ plans: [plan] });
    service = new PaymentService(prisma as any, gateway);
  });

  test('creates a new guest customer when phone is not in the database', async () => {
    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2349011111111',
    });

    assert.equal(prisma._users.length, 1);
    const created = prisma._users[0];
    assert.equal(created.phone, '+2349011111111');
    assert.equal(created.role, 'CUSTOMER');
  });

  test('resolves existing customer by phone instead of creating a duplicate', async () => {
    const existing = existingUser({ phone: '+2348077777777' });
    prisma._users.push(existing);

    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2348077777777',
    });

    assert.equal(prisma._users.length, 1);
    const payment = prisma._payments[0];
    assert.equal(payment.userId, existing.id);
  });

  test('resolves existing customer by email when phone is omitted', async () => {
    const existing = existingUser({ phone: '+2348099999999', email: 'known@example.com' });
    prisma._users.push(existing);

    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      email: 'known@example.com',
    });

    assert.equal(prisma._users.length, 1);
    const payment = prisma._payments[0];
    assert.equal(payment.userId, existing.id);
  });

  test('creates guest with email when neither phone nor email matches existing record', async () => {
    await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      email: 'newguest@example.com',
    });

    assert.equal(prisma._users.length, 1);
    const created = prisma._users[0];
    assert.equal(created.email, 'newguest@example.com');
    assert.ok(created.phone);
  });
});

describe('PaymentService.initiatePayment — contact validation', () => {
  test('throws when neither phone nor email is provided', async () => {
    const plan = activePlan();
    const gateway = new FakePaymentGateway();
    const prisma = makeFakePrisma({ plans: [plan] });
    const service = new PaymentService(prisma as any, gateway);

    await assert.rejects(
      () => service.initiatePayment({ planId: plan.id, amount: 100 }),
      { message: /at least one of phone or email/i }
    );

    assert.equal(gateway.initiatedPayments.length, 0);
    assert.equal(prisma._payments.length, 0);
    assert.equal(prisma._users.length, 0);
  });
});

describe('PaymentService.initiatePayment — authorization_url forwarding', () => {
  test('includes authorization_url in result when gateway provides one', async () => {
    const plan = activePlan();
    const gateway = new FakePaymentGateway({ referencePrefix: 'url_ref_' });
    const prisma = makeFakePrisma({ plans: [plan] });
    const service = new PaymentService(prisma as any, gateway);

    const result = await service.initiatePayment({
      planId: plan.id,
      amount: 100,
      phone: '+2348000000099',
    });

    assert.ok(result.authorization_url, 'authorization_url should be forwarded');
    assert.ok(result.authorization_url!.startsWith('https://'), 'should be a URL');
  });
});

describe('PaymentService.initiatePayment — inactive plan rejection', () => {
  test('throws when plan does not exist', async () => {
    const gateway = new FakePaymentGateway();
    const prisma = makeFakePrisma({ plans: [] });
    const service = new PaymentService(prisma as any, gateway);

    await assert.rejects(
      () => service.initiatePayment({ planId: 'nonexistent-plan-id', amount: 100, phone: '+2341' }),
      { message: /plan not found/i }
    );
  });

  test('throws when plan exists but is inactive', async () => {
    const inactivePlan = activePlan({ isActive: false });
    const gateway = new FakePaymentGateway();
    const prisma = makeFakePrisma({ plans: [inactivePlan] });
    const service = new PaymentService(prisma as any, gateway);

    await assert.rejects(
      () => service.initiatePayment({ planId: inactivePlan.id, amount: 100, phone: '+2341' }),
      { message: /plan not found/i }
    );
  });

  test('does not call gateway or create records when plan is invalid', async () => {
    const gateway = new FakePaymentGateway();
    const prisma = makeFakePrisma({ plans: [] });
    const service = new PaymentService(prisma as any, gateway);

    await assert.rejects(() =>
      service.initiatePayment({ planId: 'bad', amount: 100, phone: '+2341' })
    );

    assert.equal(gateway.initiatedPayments.length, 0);
    assert.equal(prisma._payments.length, 0);
  });
});

class FakeSessionService implements SessionServiceLike {
  public sessions: any[] = [];
  constructor(private prisma?: any) {}

  async findActiveSessionForFulfillment(params: {
    userId: string;
    planId: string;
    macAddress?: string | null;
  }) {
    const store: any[] = this.prisma?._sessions ?? this.sessions;
    const matches = store.filter(
      (s) =>
        s.status === 'ACTIVE' &&
        s.planId === params.planId &&
        (s.userId === params.userId || (params.macAddress && s.macAddress === params.macAddress))
    );
    matches.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    return matches[0] ?? null;
  }

  async fulfillPaidSession(params: {
    userId: string;
    planId: string;
    macAddress?: string | null;
    phone?: string;
    email?: string;
  }) {
    const existing = await this.findActiveSessionForFulfillment({
      userId: params.userId,
      planId: params.planId,
      macAddress: params.macAddress,
    });
    if (existing) {
      return { session: existing, sessionToken: existing.sessionToken, outcome: 'reused' as const };
    }

    const sessionToken = crypto.randomBytes(16).toString('hex');
    const sess = {
      id: makeId(),
      userId: params.userId,
      planId: params.planId,
      macAddress: params.macAddress ?? null,
      sessionToken,
      phone: params.phone ?? null,
      email: params.email ?? null,
      status: 'ACTIVE',
      startTime: new Date(),
      endTime: new Date(Date.now() + 3600000),
      dataUsed: BigInt(0),
      routerId: null,
    };
    this.sessions.push(sess);
    if (this.prisma?._sessions) {
      this.prisma._sessions.push(sess);
    }
    return { session: sess, sessionToken, outcome: 'created' as const };
  }
}

describe('PaymentService.handleWebhook — signature verification & rejection', () => {
  let gateway: FakePaymentGateway;
  let prisma: any;
  let fakeSession: FakeSessionService;
  let service: PaymentService;

  beforeEach(() => {
    gateway = new FakePaymentGateway({ secretKey: 'webhook_test_secret' });
    prisma = makeFakePrisma();
    fakeSession = new FakeSessionService(prisma);
    service = new PaymentService(prisma, gateway, fakeSession as any);
  });

  test('rejects unverified requests with invalid signature', async () => {
    const payload = JSON.stringify({ event: 'charge.success', data: { reference: 'ref_123' } });
    await assert.rejects(
      () => service.handleWebhook(payload, 'invalid_signature_hex'),
      { message: /invalid webhook signature/i }
    );
  });

  test('accepts requests with valid cryptographic HMAC signature', async () => {
    const payload = JSON.stringify({ event: 'ignored.event', data: {} });
    const validSig = gateway.createWebhookSignature(payload);

    const res = await service.handleWebhook(payload, validSig);
    assert.ok(res);
  });
});

describe('PaymentService.handleWebhook & fulfillPayment — successful charge fulfillment', () => {
  let gateway: FakePaymentGateway;
  let prisma: any;
  let fakeSession: FakeSessionService;
  let service: PaymentService;
  let user: FakeUser;
  let plan: FakePlan;

  beforeEach(() => {
    user = existingUser({ phone: '+254712345678' });
    plan = activePlan({ duration: 2 });
    gateway = new FakePaymentGateway({ secretKey: 'secret_fulfill' });
    prisma = makeFakePrisma({ users: [user], plans: [plan] });
    fakeSession = new FakeSessionService(prisma);
    service = new PaymentService(prisma, gateway, fakeSession as any);
  });

  test('transitions pending payment to completed and activates network session', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 200,
        status: 'PENDING',
        checkoutRequestId: 'checkout_ref_001'
      }
    });

    const payload = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'checkout_ref_001',
        amount: 20000,
        metadata: { paymentId: payment.id }
      }
    });
    const sig = gateway.createWebhookSignature(payload);

    await service.handleWebhook(payload, sig);

    const updatedPayment = prisma._payments.find((p: any) => p.id === payment.id);
    assert.equal(updatedPayment.status, 'COMPLETED');
    assert.equal(updatedPayment.paymentReference, 'checkout_ref_001');

    assert.equal(fakeSession.sessions.length, 1);
    assert.equal(fakeSession.sessions[0].userId, user.id);
    assert.equal(fakeSession.sessions[0].planId, plan.id);
    assert.ok(fakeSession.sessions[0].sessionToken);
  });

  test('stores customer phone and email on session record on fulfillment', async () => {
    const userWithEmail = existingUser({ phone: '+254799887766', email: 'guest@example.com' });
    prisma._users.push(userWithEmail);
    const payment = await prisma.payment.create({
      data: {
        userId: userWithEmail.id,
        planId: plan.id,
        amount: 250,
        status: 'PENDING',
        checkoutRequestId: 'checkout_identity_001'
      }
    });

    const payload = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'checkout_identity_001',
        amount: 25000,
        customer: {
          phone: '+254799887766',
          email: 'guest@example.com'
        }
      }
    });
    const sig = gateway.createWebhookSignature(payload);
    await service.handleWebhook(payload, sig);

    assert.equal(fakeSession.sessions.length, 1);
    assert.equal(fakeSession.sessions[0].phone, '+254799887766');
    assert.equal(fakeSession.sessions[0].email, 'guest@example.com');
  });

  test('fulfills payment using metadata paymentId when reference lookup falls back', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 150,
        status: 'PENDING',
        checkoutRequestId: 'internal_chk_123'
      }
    });

    const payload = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'external_gateway_ref_999',
        metadata: { paymentId: payment.id }
      }
    });
    const sig = gateway.createWebhookSignature(payload);

    await service.handleWebhook(payload, sig);

    const updatedPayment = prisma._payments.find((p: any) => p.id === payment.id);
    assert.equal(updatedPayment.status, 'COMPLETED');
    assert.equal(updatedPayment.paymentReference, 'external_gateway_ref_999');
    assert.equal(fakeSession.sessions.length, 1);
  });
});

describe('PaymentService.checkStatus — polling & gateway verification', () => {
  let gateway: FakePaymentGateway;
  let prisma: any;
  let fakeSession: FakeSessionService;
  let service: PaymentService;
  let user: FakeUser;
  let plan: FakePlan;

  beforeEach(() => {
    user = existingUser({ phone: '+254700000000' });
    plan = activePlan();
    gateway = new FakePaymentGateway();
    prisma = makeFakePrisma({ users: [user], plans: [plan] });
    fakeSession = new FakeSessionService(prisma);
    service = new PaymentService(prisma, gateway, fakeSession as any);
  });

  test('returns completed status and active session token when payment is already COMPLETED', async () => {
    await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 100,
        status: 'COMPLETED',
        checkoutRequestId: 'poll_completed_ref'
      }
    });
    await prisma.session.create({
      data: {
        userId: user.id,
        planId: plan.id,
        sessionToken: 'token_existing_active',
        status: 'ACTIVE'
      }
    });

    const result = await service.checkStatus('poll_completed_ref');
    assert.equal(result.status, 'completed');
    assert.equal(result.sessionToken, 'token_existing_active');
    assert.equal(fakeSession.sessions.length, 0);
  });

  test('triggers fulfillment when payment is PENDING and gateway confirms settlement', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 100,
        status: 'PENDING',
        checkoutRequestId: 'poll_pending_settled'
      }
    });

    gateway.setTransactionStatus('poll_pending_settled', {
      status: 'success',
      amount: 10000,
      reference: 'poll_pending_settled'
    });

    const result = await service.checkStatus('poll_pending_settled');

    assert.equal(result.status, 'completed');
    assert.ok(result.sessionToken);

    const updatedPayment = prisma._payments.find((p: any) => p.id === payment.id);
    assert.equal(updatedPayment.status, 'COMPLETED');
    assert.equal(fakeSession.sessions.length, 1);
  });

  test('returns pending status when payment is PENDING and gateway verification is not successful', async () => {
    await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 100,
        status: 'PENDING',
        checkoutRequestId: 'poll_not_yet_paid'
      }
    });

    gateway.setTransactionStatus('poll_not_yet_paid', {
      status: 'pending',
      amount: 10000
    });

    const result = await service.checkStatus('poll_not_yet_paid');
    assert.equal(result.status, 'pending');
    assert.equal(result.sessionToken, undefined);
    assert.equal(fakeSession.sessions.length, 0);
  });

  test('throws error when payment is not found', async () => {
    await assert.rejects(
      () => service.checkStatus('non_existent_ref'),
      { message: /payment not found/i }
    );
  });
});

describe('PaymentService — idempotent fulfillment & concurrency race safety', () => {
  let gateway: FakePaymentGateway;
  let prisma: any;
  let fakeSession: FakeSessionService;
  let service: PaymentService;
  let user: FakeUser;
  let plan: FakePlan;

  beforeEach(() => {
    user = existingUser({ phone: '+254711111111' });
    plan = activePlan();
    gateway = new FakePaymentGateway({ secretKey: 'race_secret' });
    prisma = makeFakePrisma({ users: [user], plans: [plan] });
    fakeSession = new FakeSessionService(prisma);
    service = new PaymentService(prisma, gateway, fakeSession as any);
  });

  test('repeated webhook calls for the same payment reference execute fulfillment exactly once', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 100,
        status: 'PENDING',
        checkoutRequestId: 'repeat_ref_1'
      }
    });

    const payload = JSON.stringify({
      event: 'charge.success',
      data: { reference: 'repeat_ref_1', metadata: { paymentId: payment.id } }
    });
    const sig = gateway.createWebhookSignature(payload);

    await service.handleWebhook(payload, sig);
    await service.handleWebhook(payload, sig);
    await service.handleWebhook(payload, sig);

    assert.equal(fakeSession.sessions.length, 1, 'Only one session should be created');
  });

  test('concurrent webhook and polling requests execute exactly-once fulfillment without duplicated sessions', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 100,
        status: 'PENDING',
        checkoutRequestId: 'concurrent_ref_99'
      }
    });

    gateway.setTransactionStatus('concurrent_ref_99', {
      status: 'success',
      amount: 10000,
      reference: 'concurrent_ref_99'
    });

    const payload = JSON.stringify({
      event: 'charge.success',
      data: { reference: 'concurrent_ref_99', metadata: { paymentId: payment.id } }
    });
    const sig = gateway.createWebhookSignature(payload);

    const results = await Promise.all([
      service.handleWebhook(payload, sig),
      service.checkStatus('concurrent_ref_99'),
      service.handleWebhook(payload, sig),
      service.checkStatus('concurrent_ref_99'),
      service.checkStatus('concurrent_ref_99'),
    ]);

    assert.equal(fakeSession.sessions.length, 1, 'Exactly one network session created');

    const pollResults = [results[1], results[3], results[4]];
    for (const res of pollResults) {
      assert.equal(res.status, 'completed');
      assert.ok(res.sessionToken);
    }
  });
});

describe('PaymentService.getUserPayments — customer payment history', () => {
  let prisma: ReturnType<typeof makeFakePrisma>;
  let gateway: FakePaymentGateway;
  let service: PaymentService;
  let user1: FakeUser;
  let user2: FakeUser;
  let plan1: FakePlan;
  let plan2: FakePlan;

  beforeEach(() => {
    user1 = {
      id: 'usr-1',
      phone: '+2348011111111',
      email: 'user1@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Alice',
      lastName: 'Smith',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    user2 = {
      id: 'usr-2',
      phone: '+2348022222222',
      email: 'user2@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Bob',
      lastName: 'Jones',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    plan1 = {
      id: 'plan-daily',
      name: 'Daily Pass',
      isActive: true,
      price: 500,
      duration: 1440,
      dataLimit: '5GB',
      speedLimit: '10Mbps',
      routerId: 'rtr-1',
    };
    plan2 = {
      id: 'plan-weekly',
      name: 'Weekly Pass',
      isActive: true,
      price: 2500,
      duration: 10080,
      dataLimit: '25GB',
      speedLimit: '20Mbps',
      routerId: 'rtr-1',
    };

    prisma = makeFakePrisma({
      users: [user1, user2],
      plans: [plan1, plan2],
      payments: [
        {
          id: 'pay-1',
          userId: user1.id,
          planId: plan1.id,
          amount: 500,
          status: 'COMPLETED',
          checkoutRequestId: 'cr-1',
          paymentReference: 'pr-1',
          paymentMethod: 'PAYSTACK',
          createdAt: new Date('2026-01-10T10:00:00Z'),
          updatedAt: new Date('2026-01-10T10:05:00Z'),
        },
        {
          id: 'pay-2',
          userId: user1.id,
          planId: plan2.id,
          amount: 2500,
          status: 'COMPLETED',
          checkoutRequestId: 'cr-2',
          paymentReference: 'pr-2',
          paymentMethod: 'PAYSTACK',
          createdAt: new Date('2026-01-20T10:00:00Z'),
          updatedAt: new Date('2026-01-20T10:05:00Z'),
        },
        {
          id: 'pay-other',
          userId: user2.id,
          planId: plan1.id,
          amount: 500,
          status: 'COMPLETED',
          checkoutRequestId: 'cr-other',
          paymentReference: 'pr-other',
          paymentMethod: 'PAYSTACK',
          createdAt: new Date('2026-01-15T10:00:00Z'),
          updatedAt: new Date('2026-01-15T10:05:00Z'),
        },
      ],
    });
    gateway = new FakePaymentGateway();
    service = new PaymentService(prisma as any, gateway);
  });

  test('returns user-scoped payments ordered by createdAt desc with plan name and duration', async () => {
    const payments = await service.getUserPayments(user1.id);
    assert.equal(payments.length, 2);
    assert.equal(payments[0].id, 'pay-2');
    assert.equal(payments[0].amount, 2500);
    assert.equal(payments[0].plan.name, 'Weekly Pass');
    assert.equal(payments[0].plan.duration, 10080);

    assert.equal(payments[1].id, 'pay-1');
    assert.equal(payments[1].plan.name, 'Daily Pass');
    assert.equal(payments[1].plan.duration, 1440);
  });

  test('enforces user isolation: does not return payments of other users', async () => {
    const user1Payments = await service.getUserPayments(user1.id);
    assert.ok(user1Payments.every((p: any) => p.userId === user1.id));
    assert.ok(!user1Payments.some((p: any) => p.id === 'pay-other'));

    const user2Payments = await service.getUserPayments(user2.id);
    assert.equal(user2Payments.length, 1);
    assert.equal(user2Payments[0].id, 'pay-other');
  });

  test('returns empty array when user has no payments', async () => {
    const emptyPayments = await service.getUserPayments('non-existent-user');
    assert.deepEqual(emptyPayments, []);
  });
});

describe('PaymentService.getUserPaymentById — single payment lookup', () => {
  let prisma: ReturnType<typeof makeFakePrisma>;
  let gateway: FakePaymentGateway;
  let service: PaymentService;
  let user1: FakeUser;
  let user2: FakeUser;
  let plan1: FakePlan;

  beforeEach(() => {
    user1 = {
      id: 'usr-1',
      phone: '+2348011111111',
      email: 'user1@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Alice',
      lastName: 'Smith',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    user2 = {
      id: 'usr-2',
      phone: '+2348022222222',
      email: 'user2@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Bob',
      lastName: 'Jones',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    plan1 = {
      id: 'plan-daily',
      name: 'Daily Pass',
      isActive: true,
      price: 500,
      duration: 1440,
      dataLimit: '5GB',
      speedLimit: '10Mbps',
      routerId: 'rtr-1',
    };

    prisma = makeFakePrisma({
      users: [user1, user2],
      plans: [plan1],
      payments: [
        {
          id: 'pay-1',
          userId: user1.id,
          planId: plan1.id,
          amount: 500,
          status: 'COMPLETED',
          checkoutRequestId: 'cr-1',
          paymentReference: 'pr-1',
          paymentMethod: 'PAYSTACK',
          createdAt: new Date('2026-01-10T10:00:00Z'),
          updatedAt: new Date('2026-01-10T10:05:00Z'),
        },
      ],
    });
    gateway = new FakePaymentGateway();
    service = new PaymentService(prisma as any, gateway);
  });

  test('returns payment when ID matches and belongs to the user, with full plan details', async () => {
    const payment = await service.getUserPaymentById(user1.id, 'pay-1');
    assert.ok(payment);
    assert.equal(payment.id, 'pay-1');
    assert.equal(payment.userId, user1.id);
    assert.equal(payment.plan.name, 'Daily Pass');
    assert.equal(payment.plan.dataLimit, '5GB');
  });

  test('returns null when payment belongs to a different user (user isolation)', async () => {
    const payment = await service.getUserPaymentById(user2.id, 'pay-1');
    assert.equal(payment, null);
  });

  test('returns null when payment ID does not exist', async () => {
    const payment = await service.getUserPaymentById(user1.id, 'non-existent-pay');
    assert.equal(payment, null);
  });
});

describe('PaymentService.listPayments — administrative queries & filtering', () => {
  let prisma: ReturnType<typeof makeFakePrisma>;
  let gateway: FakePaymentGateway;
  let service: PaymentService;
  let user1: FakeUser;
  let user2: FakeUser;
  let plan1: FakePlan;

  beforeEach(() => {
    user1 = {
      id: 'usr-1',
      phone: '+2348011111111',
      email: 'alice@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Alice',
      lastName: 'Smith',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    user2 = {
      id: 'usr-2',
      phone: '+2348022222222',
      email: 'bob@example.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Bob',
      lastName: 'Jones',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    plan1 = {
      id: 'plan-1',
      name: 'Standard Pass',
      isActive: true,
      price: 1000,
      duration: 1440,
      dataLimit: '10GB',
      speedLimit: '10Mbps',
      routerId: null,
    };

    const payments: FakePayment[] = [
      {
        id: 'pay-jan-1',
        userId: user1.id,
        planId: plan1.id,
        amount: 1000,
        status: 'COMPLETED',
        checkoutRequestId: 'cr-jan-1',
        paymentReference: 'pr-jan-1',
        paymentMethod: 'PAYSTACK',
        createdAt: new Date('2026-01-05T10:00:00Z'),
        updatedAt: new Date('2026-01-05T10:00:00Z'),
      },
      {
        id: 'pay-jan-2',
        userId: user2.id,
        planId: plan1.id,
        amount: 1000,
        status: 'PENDING',
        checkoutRequestId: 'cr-jan-2',
        paymentReference: 'pr-jan-2',
        paymentMethod: 'PAYSTACK',
        createdAt: new Date('2026-01-15T10:00:00Z'),
        updatedAt: new Date('2026-01-15T10:00:00Z'),
      },
      {
        id: 'pay-feb-1',
        userId: user1.id,
        planId: plan1.id,
        amount: 1000,
        status: 'COMPLETED',
        checkoutRequestId: 'cr-feb-1',
        paymentReference: 'pr-feb-1',
        paymentMethod: 'PAYSTACK',
        createdAt: new Date('2026-02-10T10:00:00Z'),
        updatedAt: new Date('2026-02-10T10:00:00Z'),
      },
    ];

    prisma = makeFakePrisma({
      users: [user1, user2],
      plans: [plan1],
      payments,
    });
    gateway = new FakePaymentGateway();
    service = new PaymentService(prisma as any, gateway);
  });

  test('returns paginated payments with default pagination and user/plan fields', async () => {
    const result = await service.listPayments({});
    assert.equal(result.payments.length, 3);
    assert.deepEqual(result.pagination, {
      page: 1,
      limit: 20,
      total: 3,
      pages: 1,
    });
    assert.equal(result.payments[0].id, 'pay-feb-1');
    assert.equal(result.payments[0].user.phone, user1.phone);
    assert.equal(result.payments[0].plan.name, 'Standard Pass');
  });

  test('supports custom page and limit pagination', async () => {
    const page1 = await service.listPayments({ page: 1, limit: 2 });
    assert.equal(page1.payments.length, 2);
    assert.deepEqual(page1.pagination, {
      page: 1,
      limit: 2,
      total: 3,
      pages: 2,
    });
    assert.equal(page1.payments[0].id, 'pay-feb-1');
    assert.equal(page1.payments[1].id, 'pay-jan-2');

    const page2 = await service.listPayments({ page: 2, limit: 2 });
    assert.equal(page2.payments.length, 1);
    assert.equal(page2.payments[0].id, 'pay-jan-1');
    assert.deepEqual(page2.pagination, {
      page: 2,
      limit: 2,
      total: 3,
      pages: 2,
    });
  });

  test('filters payments by status', async () => {
    const pendingOnly = await service.listPayments({ status: 'PENDING' });
    assert.equal(pendingOnly.payments.length, 1);
    assert.equal(pendingOnly.payments[0].id, 'pay-jan-2');
    assert.equal(pendingOnly.pagination.total, 1);

    const completedOnly = await service.listPayments({ status: 'COMPLETED' });
    assert.equal(completedOnly.payments.length, 2);
    assert.equal(completedOnly.pagination.total, 2);
  });

  test('filters payments by date range (startDate & endDate)', async () => {
    const janOnly = await service.listPayments({
      startDate: '2026-01-01T00:00:00Z',
      endDate: '2026-01-31T23:59:59Z',
    });
    assert.equal(janOnly.payments.length, 2);
    assert.ok(janOnly.payments.every((p: any) => p.id.startsWith('pay-jan')));
    assert.equal(janOnly.pagination.total, 2);

    const febOnly = await service.listPayments({
      startDate: '2026-02-01T00:00:00Z',
    });
    assert.equal(febOnly.payments.length, 1);
    assert.equal(febOnly.payments[0].id, 'pay-feb-1');
  });

  test('filters payments by customer search (phone, email, names)', async () => {
    const searchPhone = await service.listPayments({ search: '80111' });
    assert.equal(searchPhone.payments.length, 2);
    assert.ok(searchPhone.payments.every((p: any) => p.userId === user1.id));

    const searchName = await service.listPayments({ search: 'Bob' });
    assert.equal(searchName.payments.length, 1);
    assert.equal(searchName.payments[0].id, 'pay-jan-2');

    const searchEmail = await service.listPayments({ search: 'alice@' });
    assert.equal(searchEmail.payments.length, 2);
  });

  test('returns all-time aggregate totals (revenue, count, pending, failed) for seeded payments in various statuses', async () => {
    prisma._payments.push({
      id: 'pay-feb-failed',
      userId: user2.id,
      planId: plan1.id,
      amount: 500,
      status: 'FAILED',
      checkoutRequestId: 'cr-feb-failed',
      paymentReference: 'pr-feb-failed',
      paymentMethod: 'PAYSTACK',
      createdAt: new Date('2026-02-12T10:00:00Z'),
      updatedAt: new Date('2026-02-12T10:00:00Z'),
    });

    const result = await service.listPayments({});
    assert.deepEqual(result.totals, {
      revenue: 2000,
      count: 4,
      pending: 1,
      failed: 1,
    });

    const filteredResult = await service.listPayments({ status: 'PENDING', page: 2, limit: 1 });
    assert.deepEqual(filteredResult.totals, {
      revenue: 2000,
      count: 4,
      pending: 1,
      failed: 1,
    });
  });
});

describe('Payment fulfillment - Seamless In-Session Trial Upgrade', () => {
  let fakePrisma: any;
  let fakeGateway: FakePaymentGateway;
  let fakeSessionService: any;
  let paymentService: PaymentService;

  let testUser: any;
  let paidPlan: any;

  beforeEach(() => {
    testUser = {
      id: 'usr-trial-upgrade',
      phone: '+254711999888',
      email: 'trialup@test.com',
      role: 'CUSTOMER',
      isActive: true,
      firstName: 'Trial',
      lastName: 'User',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    paidPlan = {
      id: 'plan-paid-gold',
      name: 'Gold Plan 24 Hours',
      isActive: true,
      price: 150,
      duration: 24,
      dataLimit: 'Unlimited',
      speedLimit: '10Mbps',
      routerId: 'r-1',
    };

    fakeGateway = new FakePaymentGateway();
    fakeSessionService = {
      createdSessions: [] as any[],
      upgradedSessions: [] as any[],
      findActiveSessionForFulfillment: async (params: {
        userId: string;
        planId: string;
        macAddress?: string | null;
      }) => {
        const store: any[] = fakePrisma._sessions ?? [];
        const matches = store.filter(
          (s) =>
            s.status === 'ACTIVE' &&
            s.planId === params.planId &&
            (s.userId === params.userId || (params.macAddress && s.macAddress === params.macAddress))
        );
        matches.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
        return matches[0] ?? null;
      },
      fulfillPaidSession: async (params: {
        userId: string;
        planId: string;
        macAddress?: string | null;
        phone?: string;
        email?: string;
      }) => {
        const existing = await fakeSessionService.findActiveSessionForFulfillment({
          userId: params.userId,
          planId: params.planId,
          macAddress: params.macAddress,
        });
        if (existing) {
          return { session: existing, sessionToken: existing.sessionToken, outcome: 'reused' };
        }

        const now = new Date();
        const store: any[] = fakePrisma._sessions ?? [];
        const activeTrial =
          store.find(
            (s) =>
              params.macAddress &&
              s.macAddress === params.macAddress &&
              s.isTrial === true &&
              s.status === 'ACTIVE' &&
              s.endTime > now
          ) ??
          store.find(
            (s) =>
              s.userId === params.userId &&
              s.isTrial === true &&
              s.status === 'ACTIVE' &&
              s.endTime > now
          );

        if (activeTrial) {
          fakeSessionService.upgradedSessions.push({
            sessionId: activeTrial.id,
            planId: params.planId,
            userId: params.userId,
          });
          activeTrial.planId = params.planId;
          activeTrial.userId = params.userId || activeTrial.userId;
          activeTrial.isTrial = false;
          activeTrial.status = 'ACTIVE';
          return {
            session: activeTrial,
            sessionToken: activeTrial.sessionToken,
            outcome: 'upgraded',
          };
        }

        const token = crypto.randomBytes(16).toString('hex');
        fakeSessionService.createdSessions.push({
          userId: params.userId,
          planId: params.planId,
          token,
        });
        const created = {
          id: 'sess-created',
          userId: params.userId,
          planId: params.planId,
          macAddress: params.macAddress ?? null,
          sessionToken: token,
          status: 'ACTIVE',
          startTime: new Date(),
          endTime: new Date(Date.now() + 3600000),
        };
        store.push(created);
        return { session: created, sessionToken: token, outcome: 'created' };
      },
    };
  });

  test('fulfilling payment upgrades active trial session matching client MAC address', async () => {
    const trialMac = '00:aa:bb:cc:dd:ee';
    const trialSession = {
      id: 'sess-active-trial-1',
      userId: null,
      planId: null,
      routerId: 'r-1',
      sessionToken: 'trial_token_123',
      macAddress: trialMac,
      status: 'ACTIVE',
      isTrial: true,
      startTime: new Date(Date.now() - 3 * 60 * 1000),
      endTime: new Date(Date.now() + 7 * 60 * 1000),
      dataUsed: BigInt(0),
    };

    fakePrisma = makeFakePrisma({
      users: [testUser],
      plans: [paidPlan],
      sessions: [trialSession],
    });

    paymentService = new PaymentService(fakePrisma, fakeGateway, fakeSessionService);

    const init = await paymentService.initiatePayment({
      planId: paidPlan.id,
      amount: paidPlan.price,
      phone: testUser.phone,
      macAddress: trialMac,
    });

    const result = await paymentService.fulfillPayment(init.reference);

    assert.equal(result.sessionToken, 'trial_token_123');
    assert.equal(result.alreadyFulfilled, false);

    assert.equal(fakeSessionService.upgradedSessions.length, 1);
    assert.equal(fakeSessionService.upgradedSessions[0].sessionId, 'sess-active-trial-1');
    assert.equal(fakeSessionService.upgradedSessions[0].planId, paidPlan.id);

    assert.equal(fakeSessionService.createdSessions.length, 0);

    assert.equal(trialSession.isTrial, false);
    assert.equal(trialSession.planId, paidPlan.id);
  });

  test('fulfillment is idempotent: subsequent checks return the upgraded session without duplicate calls', async () => {
    const trialMac = '00:aa:bb:cc:dd:ee';
    const trialSession = {
      id: 'sess-active-trial-idem',
      userId: testUser.id,
      planId: null,
      routerId: 'r-1',
      sessionToken: 'trial_token_idem',
      macAddress: trialMac,
      status: 'ACTIVE',
      isTrial: true,
      startTime: new Date(Date.now() - 2 * 60 * 1000),
      endTime: new Date(Date.now() + 8 * 60 * 1000),
      dataUsed: BigInt(0),
    };

    fakePrisma = makeFakePrisma({
      users: [testUser],
      plans: [paidPlan],
      sessions: [trialSession],
    });

    paymentService = new PaymentService(fakePrisma, fakeGateway, fakeSessionService);

    const init = await paymentService.initiatePayment({
      planId: paidPlan.id,
      amount: paidPlan.price,
      phone: testUser.phone,
      macAddress: trialMac,
    });

    const res1 = await paymentService.fulfillPayment(init.reference);
    assert.equal(res1.sessionToken, 'trial_token_idem');
    assert.equal(res1.alreadyFulfilled, false);

    const res2 = await paymentService.fulfillPayment(init.reference);
    assert.equal(res2.sessionToken, 'trial_token_idem');
    assert.equal(res2.alreadyFulfilled, true);

    assert.equal(fakeSessionService.upgradedSessions.length, 1);
    assert.equal(fakeSessionService.createdSessions.length, 0);
  });

  test('fulfilling payment creates new session when trial session is already expired', async () => {
    const trialMac = '00:aa:bb:cc:dd:ee';
    const expiredTrialSession = {
      id: 'sess-expired-trial',
      userId: null,
      planId: null,
      routerId: 'r-1',
      sessionToken: 'trial_token_old',
      macAddress: trialMac,
      status: 'ACTIVE',
      isTrial: true,
      startTime: new Date(Date.now() - 15 * 60 * 1000),
      endTime: new Date(Date.now() - 5 * 60 * 1000),
      dataUsed: BigInt(0),
    };

    fakePrisma = makeFakePrisma({
      users: [testUser],
      plans: [paidPlan],
      sessions: [expiredTrialSession],
    });

    paymentService = new PaymentService(fakePrisma, fakeGateway, fakeSessionService);

    const init = await paymentService.initiatePayment({
      planId: paidPlan.id,
      amount: paidPlan.price,
      phone: testUser.phone,
      macAddress: trialMac,
    });

    const result = await paymentService.fulfillPayment(init.reference);

    assert.equal(fakeSessionService.upgradedSessions.length, 0);
    assert.equal(fakeSessionService.createdSessions.length, 1);
    assert.ok(result.sessionToken);
    assert.notEqual(result.sessionToken, 'trial_token_old');
  });
});

describe('PaymentService.handleWebhook — Bachs events & timestamp verification', () => {
  const webhookSecret = 'bachs_wh_secret_test';
  let gateway: BachsGateway;
  let prisma: any;
  let fakeSession: FakeSessionService;
  let service: PaymentService;
  let user: FakeUser;
  let plan: FakePlan;

  function signBachsPayload(rawBody: string, timestamp: string): string {
    return crypto
      .createHmac('sha256', webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
  }

  beforeEach(() => {
    user = existingUser({ phone: '+254712345678', email: 'bachs@example.com' });
    plan = activePlan({ duration: 2 });
    gateway = new BachsGateway({
      apiKey: 'sk_sandbox_test_key',
      webhookSecret,
    });
    prisma = makeFakePrisma({ users: [user], plans: [plan] });
    fakeSession = new FakeSessionService(prisma);
    service = new PaymentService(prisma, gateway, fakeSession as any);
  });

  test('rejects missing or expired timestamp when verifying Bachs signature', async () => {
    const rawBody = JSON.stringify({ event: 'collection.succeeded', data: { checkout_id: 'chk_1' } });
    const expiredTs = String(Math.floor(Date.now() / 1000) - 400);
    const expiredSig = signBachsPayload(rawBody, expiredTs);

    await assert.rejects(
      () => service.handleWebhook(rawBody, expiredSig, expiredTs),
      { message: /invalid webhook signature/i }
    );

    await assert.rejects(
      () => service.handleWebhook(rawBody, expiredSig),
      { message: /invalid webhook signature/i }
    );
  });

  test('processes collection.succeeded via data.checkout_id and deduplicates dual-fired checkout.completed', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 200,
        status: 'PENDING',
        checkoutRequestId: 'chk_dual_001',
      },
    });

    const ts = String(Math.floor(Date.now() / 1000));
    const collectionBody = JSON.stringify({
      event: 'collection.succeeded',
      data: {
        checkout_id: 'chk_dual_001',
        metadata: { paymentId: payment.id },
      },
    });
    const checkoutBody = JSON.stringify({
      event: 'checkout.completed',
      data: {
        checkout_id: 'chk_dual_001',
        metadata: { paymentId: payment.id },
      },
    });

    await service.handleWebhook(collectionBody, signBachsPayload(collectionBody, ts), ts);
    await service.handleWebhook(checkoutBody, signBachsPayload(checkoutBody, ts), ts);

    const updated = prisma._payments.find((p: any) => p.id === payment.id);
    assert.equal(updated.status, 'COMPLETED');
    assert.equal(updated.paymentReference, 'chk_dual_001');
    assert.equal(fakeSession.sessions.length, 1);
  });

  test('processes checkout.completed resolving payment via metadata.paymentId fallback', async () => {
    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: 200,
        status: 'PENDING',
        checkoutRequestId: 'chk_initial_old',
      },
    });

    const ts = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      event: 'checkout.completed',
      data: {
        checkout_id: 'chk_new_ref_999',
        metadata: { paymentId: payment.id },
      },
    });

    await service.handleWebhook(rawBody, signBachsPayload(rawBody, ts), ts);

    const updated = prisma._payments.find((p: any) => p.id === payment.id);
    assert.equal(updated.status, 'COMPLETED');
    assert.equal(updated.paymentReference, 'chk_new_ref_999');
    assert.equal(fakeSession.sessions.length, 1);
  });
});

describe('PaymentService — default gateway & lazy initialization', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.BACHS_API_KEY;
    delete process.env.MOCK_SERVICES;
  });

  test('defaults to BachsGateway when no gateway is injected and initializes lazily', () => {
    const service = new PaymentService(makeFakePrisma() as any);

    process.env.MOCK_SERVICES = 'true';
    assert.ok((service as any).gateway instanceof BachsGateway);

    process.env = originalEnv;
  });
});

describe('PaymentService — mock mode 5s Bachs webhook simulation (MOCK_SERVICES=true)', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv, MOCK_SERVICES: 'true' };
    delete process.env.BACHS_API_KEY;
    delete process.env.BACHS_WEBHOOK_SECRET;
    globalThis.fetch = async () => {
      throw new Error('fetch should not be called in MOCK_SERVICES=true mode');
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  });

  test('schedules collection.succeeded webhook after 5s with valid signature and fulfills payment', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });

    const user = existingUser({ phone: '+254712345678', email: 'mockflow@example.com' });
    const plan = activePlan({ price: 500, duration: 2 });
    const prisma = makeFakePrisma({ users: [user], plans: [plan] });
    const fakeSession = new FakeSessionService(prisma);
    const service = new PaymentService(prisma, undefined, fakeSession as any);

    const init = await service.initiatePayment({
      planId: plan.id,
      amount: plan.price,
      phone: user.phone!,
      email: user.email!,
    });

    assert.ok(init.reference.startsWith('chk_mock_'));

    const beforePoll = await service.checkStatus(init.reference);
    assert.equal(beforePoll.status, 'pending');
    assert.equal(fakeSession.sessions.length, 0);

    t.mock.timers.tick(5000);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    const updated = prisma._payments.find((p: any) => p.checkoutRequestId === init.reference);
    assert.equal(updated.status, 'COMPLETED');
    assert.equal(updated.paymentReference, init.reference);
    assert.equal(fakeSession.sessions.length, 1);

    const afterPoll = await service.checkStatus(init.reference);
    assert.equal(afterPoll.status, 'completed');
    assert.ok(afterPoll.sessionToken);
  });
});

describe('PaymentService — SessionServiceLike delegation without direct session queries', () => {
  test('delegates fulfillment and idempotent lookup to SessionServiceLike without querying prisma.session', async () => {
    const user = existingUser({ phone: '+254711000111', email: 'delegate@example.com' });
    const plan = activePlan({ price: 300, duration: 3 });
    const prisma = makeFakePrisma({ users: [user], plans: [plan] });
    prisma.session = {
      findFirst: async () => {
        throw new Error('PaymentService must not query prisma.session directly');
      },
      findUnique: async () => {
        throw new Error('PaymentService must not query prisma.session directly');
      },
      create: async () => {
        throw new Error('PaymentService must not query prisma.session directly');
      },
    };

    const gateway = new FakePaymentGateway();
    const calls: { lookup: any[]; fulfill: any[] } = { lookup: [], fulfill: [] };
    const storedSession = { id: 'sess-delegated', sessionToken: 'tok_delegated_123' };
    let fulfilled = false;

    const adapter: SessionServiceLike = {
      findActiveSessionForFulfillment: async (params: any) => {
        calls.lookup.push(params);
        return fulfilled ? storedSession : null;
      },
      fulfillPaidSession: async (params: any) => {
        calls.fulfill.push(params);
        fulfilled = true;
        return { session: storedSession, sessionToken: storedSession.sessionToken, outcome: 'created' };
      },
    };

    const service = new PaymentService(prisma, gateway, adapter);
    const init = await service.initiatePayment({
      planId: plan.id,
      amount: plan.price,
      phone: user.phone!,
      macAddress: 'AA-BB-CC-DD-EE-11',
    });

    const first = await service.fulfillPayment(init.reference);
    assert.equal(first.alreadyFulfilled, false);
    assert.equal(first.sessionToken, 'tok_delegated_123');
    assert.equal(calls.fulfill.length, 1);
    assert.deepEqual(calls.fulfill[0], {
      userId: user.id,
      planId: plan.id,
      macAddress: 'aa:bb:cc:dd:ee:11',
      phone: user.phone,
      email: 'delegate@example.com',
    });

    const second = await service.fulfillPayment(init.reference);
    assert.equal(second.alreadyFulfilled, true);
    assert.equal(second.sessionToken, 'tok_delegated_123');
    assert.equal(calls.lookup.length, 1);
    assert.equal(calls.fulfill.length, 1);
  });
});

