import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

export interface MockStore {
  operators: any[];
  subscriptionPayments: any[];
  passwordResetTokens: any[];
  users: any[];
  routers: any[];
  plans: any[];
  sessions: any[];
  payments: any[];
  voucherBatches: any[];
  vouchers: any[];
}

export type MockPrismaClient = PrismaClient & {
  _store: MockStore;
  _reset: () => void;
};

type ModelName = keyof MockStore;

interface RelationDef {
  type: 'one' | 'many';
  target: ModelName;
  foreignKey: string;
  localKey: string;
}

const RELATIONS: Record<ModelName, Record<string, RelationDef>> = {
  operators: {
    users: { type: 'many', target: 'users', foreignKey: 'operatorId', localKey: 'id' },
    routers: { type: 'many', target: 'routers', foreignKey: 'operatorId', localKey: 'id' },
    plans: { type: 'many', target: 'plans', foreignKey: 'operatorId', localKey: 'id' },
    sessions: { type: 'many', target: 'sessions', foreignKey: 'operatorId', localKey: 'id' },
    payments: { type: 'many', target: 'payments', foreignKey: 'operatorId', localKey: 'id' },
    subscriptionPayments: {
      type: 'many',
      target: 'subscriptionPayments',
      foreignKey: 'operatorId',
      localKey: 'id',
    },
    voucherBatches: { type: 'many', target: 'voucherBatches', foreignKey: 'operatorId', localKey: 'id' },
    vouchers: { type: 'many', target: 'vouchers', foreignKey: 'operatorId', localKey: 'id' },
  },
  subscriptionPayments: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
  },
  passwordResetTokens: {
    user: { type: 'one', target: 'users', foreignKey: 'id', localKey: 'userId' },
  },
  users: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    sessions: { type: 'many', target: 'sessions', foreignKey: 'userId', localKey: 'id' },
    payments: { type: 'many', target: 'payments', foreignKey: 'userId', localKey: 'id' },
    passwordResetTokens: {
      type: 'many',
      target: 'passwordResetTokens',
      foreignKey: 'userId',
      localKey: 'id',
    },
  },
  routers: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    plans: { type: 'many', target: 'plans', foreignKey: 'routerId', localKey: 'id' },
    sessions: { type: 'many', target: 'sessions', foreignKey: 'routerId', localKey: 'id' },
    voucherBatches: { type: 'many', target: 'voucherBatches', foreignKey: 'routerId', localKey: 'id' },
    vouchers: { type: 'many', target: 'vouchers', foreignKey: 'routerId', localKey: 'id' },
  },
  plans: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    router: { type: 'one', target: 'routers', foreignKey: 'id', localKey: 'routerId' },
    sessions: { type: 'many', target: 'sessions', foreignKey: 'planId', localKey: 'id' },
    payments: { type: 'many', target: 'payments', foreignKey: 'planId', localKey: 'id' },
    voucherBatches: { type: 'many', target: 'voucherBatches', foreignKey: 'planId', localKey: 'id' },
    vouchers: { type: 'many', target: 'vouchers', foreignKey: 'planId', localKey: 'id' },
  },
  sessions: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    user: { type: 'one', target: 'users', foreignKey: 'id', localKey: 'userId' },
    plan: { type: 'one', target: 'plans', foreignKey: 'id', localKey: 'planId' },
    router: { type: 'one', target: 'routers', foreignKey: 'id', localKey: 'routerId' },
    voucher: { type: 'one', target: 'vouchers', foreignKey: 'sessionId', localKey: 'id' },
  },
  payments: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    user: { type: 'one', target: 'users', foreignKey: 'id', localKey: 'userId' },
    plan: { type: 'one', target: 'plans', foreignKey: 'id', localKey: 'planId' },
  },
  voucherBatches: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    plan: { type: 'one', target: 'plans', foreignKey: 'id', localKey: 'planId' },
    router: { type: 'one', target: 'routers', foreignKey: 'id', localKey: 'routerId' },
    vouchers: { type: 'many', target: 'vouchers', foreignKey: 'batchId', localKey: 'id' },
  },
  vouchers: {
    operator: { type: 'one', target: 'operators', foreignKey: 'id', localKey: 'operatorId' },
    batch: { type: 'one', target: 'voucherBatches', foreignKey: 'id', localKey: 'batchId' },
    plan: { type: 'one', target: 'plans', foreignKey: 'id', localKey: 'planId' },
    router: { type: 'one', target: 'routers', foreignKey: 'id', localKey: 'routerId' },
    session: { type: 'one', target: 'sessions', foreignKey: 'id', localKey: 'sessionId' },
  },
};

function compareValues(a: any, b: any): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  if (va < vb) return -1;
  if (va > vb) return 1;
  return 0;
}

function matchesFilter(value: any, filter: any): boolean {
  if (filter === undefined) return true;
  if (filter === null || typeof filter !== 'object' || filter instanceof Date) {
    if (value instanceof Date && filter instanceof Date) {
      return value.getTime() === filter.getTime();
    }
    return value === filter;
  }

  if ('equals' in filter && filter.equals !== undefined) {
    if (value !== filter.equals) return false;
  }
  if ('not' in filter) {
    if (filter.not === null) {
      if (value === null || value === undefined) return false;
    } else if (typeof filter.not === 'object') {
      if (matchesFilter(value, filter.not)) return false;
    } else if (value === filter.not) {
      return false;
    }
  }
  if ('in' in filter && Array.isArray(filter.in)) {
    if (!filter.in.includes(value)) return false;
  }
  if ('notIn' in filter && Array.isArray(filter.notIn)) {
    if (filter.notIn.includes(value)) return false;
  }
  if ('gt' in filter && filter.gt !== undefined) {
    if (value === null || value === undefined || compareValues(value, filter.gt) <= 0) return false;
  }
  if ('gte' in filter && filter.gte !== undefined) {
    if (value === null || value === undefined || compareValues(value, filter.gte) < 0) return false;
  }
  if ('lt' in filter && filter.lt !== undefined) {
    if (value === null || value === undefined || compareValues(value, filter.lt) >= 0) return false;
  }
  if ('lte' in filter && filter.lte !== undefined) {
    if (value === null || value === undefined || compareValues(value, filter.lte) > 0) return false;
  }
  if ('contains' in filter && filter.contains !== undefined) {
    if (typeof value !== 'string') return false;
    const needle = String(filter.contains);
    if (filter.mode === 'insensitive') {
      if (!value.toLowerCase().includes(needle.toLowerCase())) return false;
    } else {
      if (!value.includes(needle)) return false;
    }
  }
  if ('startsWith' in filter && filter.startsWith !== undefined) {
    if (typeof value !== 'string') return false;
    const prefix = String(filter.startsWith);
    if (filter.mode === 'insensitive') {
      if (!value.toLowerCase().startsWith(prefix.toLowerCase())) return false;
    } else {
      if (!value.startsWith(prefix)) return false;
    }
  }
  if ('endsWith' in filter && filter.endsWith !== undefined) {
    if (typeof value !== 'string') return false;
    const suffix = String(filter.endsWith);
    if (filter.mode === 'insensitive') {
      if (!value.toLowerCase().endsWith(suffix.toLowerCase())) return false;
    } else {
      if (!value.endsWith(suffix)) return false;
    }
  }

  return true;
}

function matchesWhere(record: any, where: any, model: ModelName, store: MockStore): boolean {
  if (!where) return true;

  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;

    if (key === 'OR') {
      const clauses = condition as any[];
      if (clauses.length > 0 && !clauses.some((c) => matchesWhere(record, c, model, store))) {
        return false;
      }
      continue;
    }

    if (key === 'AND') {
      const clauses = Array.isArray(condition) ? condition : [condition];
      if (!clauses.every((c) => matchesWhere(record, c, model, store))) {
        return false;
      }
      continue;
    }

    if (key === 'NOT') {
      const clauses = Array.isArray(condition) ? condition : [condition];
      if (clauses.some((c) => matchesWhere(record, c, model, store))) {
        return false;
      }
      continue;
    }

    if (key === 'operatorId_phone' && condition !== null && typeof condition === 'object') {
      const composite = condition as { operatorId?: string | null; phone?: string };
      if (record.operatorId !== (composite.operatorId ?? null) || record.phone !== composite.phone) {
        return false;
      }
      continue;
    }

    if (key === 'operatorId_code' && condition !== null && typeof condition === 'object') {
      const composite = condition as { operatorId?: string; code?: string };
      if (record.operatorId !== composite.operatorId || record.code !== composite.code) {
        return false;
      }
      continue;
    }

    const rel = RELATIONS[model]?.[key];
    if (rel && condition !== null && typeof condition === 'object' && !(condition instanceof Date)) {
      if (rel.type === 'one') {
        const target = store[rel.target].find((r) => r[rel.foreignKey] === record[rel.localKey]);
        if (!target || !matchesWhere(target, condition, rel.target, store)) return false;
      } else {
        const children = store[rel.target].filter((r) => r[rel.foreignKey] === record[rel.localKey]);
        if ('some' in condition) {
          if (!children.some((c) => matchesWhere(c, (condition as any).some, rel.target, store))) return false;
        }
        if ('every' in condition) {
          if (!children.every((c) => matchesWhere(c, (condition as any).every, rel.target, store))) return false;
        }
        if ('none' in condition) {
          if (children.some((c) => matchesWhere(c, (condition as any).none, rel.target, store))) return false;
        }
      }
      continue;
    }

    if (!matchesFilter(record[key], condition)) {
      return false;
    }
  }

  return true;
}

function sortRecords(records: any[], orderBy: any): any[] {
  if (!orderBy) return records;
  const orderList = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...records].sort((a, b) => {
    for (const clause of orderList) {
      for (const [field, dir] of Object.entries(clause)) {
        const cmp = compareValues(a[field], b[field]);
        if (cmp !== 0) return dir === 'desc' ? -cmp : cmp;
      }
    }
    return 0;
  });
}

function applySelectAndInclude(
  record: any,
  args: { select?: any; include?: any } | undefined,
  model: ModelName,
  store: MockStore
): any {
  if (!record) return null;

  const base: any = args?.select ? {} : { ...record };

  if (args?.select) {
    for (const [key, val] of Object.entries(args.select)) {
      if (!val) continue;
      if (key === '_count') {
        base._count = computeCount(record, val as any, model, store);
      } else if (RELATIONS[model]?.[key]) {
        base[key] = resolveRelation(record, RELATIONS[model][key], val, store);
      } else {
        base[key] = record[key];
      }
    }
  }

  if (args?.include) {
    for (const [key, val] of Object.entries(args.include)) {
      if (!val) continue;
      if (key === '_count') {
        base._count = computeCount(record, val as any, model, store);
      } else if (RELATIONS[model]?.[key]) {
        base[key] = resolveRelation(record, RELATIONS[model][key], val, store);
      }
    }
  }

  return base;
}

function computeCount(record: any, countArg: any, model: ModelName, store: MockStore): Record<string, number> {
  const result: Record<string, number> = {};
  const selectMap = countArg?.select ?? {};
  for (const [relName, enabled] of Object.entries(selectMap)) {
    if (!enabled) continue;
    const rel = RELATIONS[model]?.[relName];
    if (rel && rel.type === 'many') {
      result[relName] = store[rel.target].filter((r) => r[rel.foreignKey] === record[rel.localKey]).length;
    }
  }
  return result;
}

function resolveRelation(record: any, rel: RelationDef, subArgs: any, store: MockStore): any {
  const nestedArgs = typeof subArgs === 'object' ? subArgs : undefined;
  if (rel.type === 'one') {
    const fkVal = record[rel.localKey];
    if (fkVal === null || fkVal === undefined) return null;
    const target = store[rel.target].find((r) => r[rel.foreignKey] === fkVal) ?? null;
    return target ? applySelectAndInclude(target, nestedArgs, rel.target, store) : null;
  }

  let children = store[rel.target].filter((r) => r[rel.foreignKey] === record[rel.localKey]);
  if (nestedArgs?.where) {
    children = children.filter((c) => matchesWhere(c, nestedArgs.where, rel.target, store));
  }
  if (nestedArgs?.orderBy) {
    children = sortRecords(children, nestedArgs.orderBy);
  }
  if (nestedArgs?.skip !== undefined || nestedArgs?.take !== undefined) {
    const start = nestedArgs.skip ?? 0;
    const end = nestedArgs.take !== undefined ? start + nestedArgs.take : undefined;
    children = children.slice(start, end);
  }
  return children.map((c) => applySelectAndInclude(c, nestedArgs, rel.target, store));
}

function applyDefaults(model: ModelName, data: any): any {
  const now = new Date();
  const id = data.id ?? crypto.randomUUID();
  const clean: any = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) clean[k] = v;
  }

  switch (model) {
    case 'operators':
      return {
        supportPhone: null,
        logoUrl: null,
        freeTrialEnabled: true,
        freeTrialDurationMinutes: 10,
        maxRouters: 5,
        billingExempt: false,
        subscriptionStatus: 'TRIAL',
        trialEndsAt: null,
        subscriptionExpiresAt: null,
        graceEndsAt: null,
        reminderMilestonesSent: [],
        activePaymentProvider: null,
        encryptedPaymentConfig: null,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'subscriptionPayments':
      return {
        status: 'PENDING',
        providerReference: null,
        checkoutUrl: null,
        periodDays: 30,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'passwordResetTokens':
      return {
        usedAt: null,
        createdAt: now,
        ...clean,
        id,
      };
    case 'users':
      return {
        operatorId: null,
        email: null,
        password: null,
        role: 'CUSTOMER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'routers':
      return {
        port: 8728,
        isActive: true,
        wgPublicKey: null,
        wgPrivateKey: null,
        wgTunnelIp: null,
        hotspotPorts: [],
        antiShare: false,
        configuredAt: null,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'plans':
      return {
        description: null,
        isActive: true,
        routerId: null,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'sessions':
      return {
        userId: null,
        planId: null,
        routerId: null,
        macAddress: null,
        ipAddress: null,
        phone: null,
        email: null,
        startTime: now,
        endTime: null,
        status: 'ACTIVE',
        isTrial: false,
        wasTrial: false,
        ...clean,
        id,
      };
    case 'payments':
      return {
        paymentReference: null,
        checkoutRequestId: null,
        status: 'PENDING',
        paymentMethod: 'BACHS',
        macAddress: null,
        createdAt: now,
        updatedAt: now,
        ...clean,
        id,
      };
    case 'voucherBatches':
      return {
        expiresAt: null,
        createdAt: now,
        ...clean,
        id,
      };
    case 'vouchers':
      return {
        status: 'UNUSED',
        expiresAt: null,
        redeemedAt: null,
        sessionId: null,
        createdAt: now,
        ...clean,
        id,
      };
  }
}

function createModelDelegate(model: ModelName, store: MockStore) {
  return {
    findUnique: async (args: any = {}) => {
      const found = store[model].find((r) => matchesWhere(r, args.where, model, store)) ?? null;
      return found ? applySelectAndInclude(found, args, model, store) : null;
    },

    findFirst: async (args: any = {}) => {
      let items = store[model].filter((r) => matchesWhere(r, args.where, model, store));
      if (args.orderBy) items = sortRecords(items, args.orderBy);
      const found = items[0] ?? null;
      return found ? applySelectAndInclude(found, args, model, store) : null;
    },

    findMany: async (args: any = {}) => {
      let items = store[model].filter((r) => matchesWhere(r, args.where, model, store));
      if (args.orderBy) items = sortRecords(items, args.orderBy);
      if (args.skip !== undefined || args.take !== undefined) {
        const start = args.skip ?? 0;
        const end = args.take !== undefined ? start + args.take : undefined;
        items = items.slice(start, end);
      }
      return items.map((r) => applySelectAndInclude(r, args, model, store));
    },

    create: async (args: any) => {
      const record = applyDefaults(model, args.data ?? {});
      if (model === 'users') {
        if (
          record.email !== null &&
          record.email !== undefined &&
          store.users.some((u) => u.email === record.email)
        ) {
          throw new Error('Unique constraint failed on the fields: (`email`)');
        }
        if (
          store.users.some(
            (u) => (u.operatorId ?? null) === (record.operatorId ?? null) && u.phone === record.phone
          )
        ) {
          throw new Error('Unique constraint failed on the fields: (`operatorId`,`phone`)');
        }
      }
      if (model === 'operators') {
        if (store.operators.some((op) => op.slug === record.slug)) {
          throw new Error('Unique constraint failed on the fields: (`slug`)');
        }
      }
      if (model === 'vouchers') {
        if (
          store.vouchers.some(
            (v) => v.operatorId === record.operatorId && v.code === record.code
          )
        ) {
          throw Object.assign(
            new Error('Unique constraint failed on the fields: (`operatorId`,`code`)'),
            { code: 'P2002' }
          );
        }
        if (
          record.sessionId !== null &&
          record.sessionId !== undefined &&
          store.vouchers.some((v) => v.sessionId === record.sessionId)
        ) {
          throw Object.assign(
            new Error('Unique constraint failed on the fields: (`sessionId`)'),
            { code: 'P2002' }
          );
        }
      }
      store[model].push(record);
      return applySelectAndInclude(record, args, model, store);
    },

    createMany: async (args: any) => {
      const rows = Array.isArray(args?.data) ? args.data : args?.data ? [args.data] : [];
      const skipDuplicates = Boolean(args?.skipDuplicates);
      let count = 0;
      const pending: any[] = [];
      for (const raw of rows) {
        const record = applyDefaults(model, raw);
        if (model === 'vouchers') {
          const dupCode =
            store.vouchers.some(
              (v) => v.operatorId === record.operatorId && v.code === record.code
            ) ||
            pending.some(
              (v) => v.operatorId === record.operatorId && v.code === record.code
            );
          if (dupCode) {
            if (skipDuplicates) continue;
            throw Object.assign(
              new Error('Unique constraint failed on the fields: (`operatorId`,`code`)'),
              { code: 'P2002' }
            );
          }
          const dupSession =
            record.sessionId !== null &&
            record.sessionId !== undefined &&
            (store.vouchers.some((v) => v.sessionId === record.sessionId) ||
              pending.some((v) => v.sessionId === record.sessionId));
          if (dupSession) {
            if (skipDuplicates) continue;
            throw Object.assign(
              new Error('Unique constraint failed on the fields: (`sessionId`)'),
              { code: 'P2002' }
            );
          }
        }
        pending.push(record);
        count++;
      }
      store[model].push(...pending);
      return { count };
    },

    update: async (args: any) => {
      const idx = store[model].findIndex((r) => matchesWhere(r, args.where, model, store));
      if (idx === -1) {
        throw new Error(`Record to update not found in ${model}`);
      }
      const patch: any = {};
      for (const [k, v] of Object.entries(args.data ?? {})) {
        if (v !== undefined) patch[k] = v;
      }
      if ('updatedAt' in store[model][idx]) {
        patch.updatedAt = new Date();
      }
      store[model][idx] = { ...store[model][idx], ...patch };
      return applySelectAndInclude(store[model][idx], args, model, store);
    },

    updateMany: async (args: any = {}) => {
      let count = 0;
      const patch: any = {};
      for (const [k, v] of Object.entries(args.data ?? {})) {
        if (v !== undefined) patch[k] = v;
      }
      store[model] = store[model].map((r) => {
        if (matchesWhere(r, args.where, model, store)) {
          count++;
          return {
            ...r,
            ...patch,
            ...('updatedAt' in r ? { updatedAt: new Date() } : {}),
          };
        }
        return r;
      });
      return { count };
    },

    delete: async (args: any) => {
      const idx = store[model].findIndex((r) => matchesWhere(r, args.where, model, store));
      if (idx === -1) {
        throw new Error(`Record to delete not found in ${model}`);
      }
      const [removed] = store[model].splice(idx, 1);
      return applySelectAndInclude(removed, args, model, store);
    },

    deleteMany: async (args: any = {}) => {
      const before = store[model].length;
      store[model] = store[model].filter((r) => !matchesWhere(r, args.where, model, store));
      return { count: before - store[model].length };
    },

    count: async (args: any = {}) => {
      return store[model].filter((r) => matchesWhere(r, args.where, model, store)).length;
    },

    aggregate: async (args: any = {}) => {
      const items = store[model].filter((r) => matchesWhere(r, args.where, model, store));
      const result: any = {};
      if (args._sum) {
        result._sum = {};
        for (const [field, enabled] of Object.entries(args._sum)) {
          if (!enabled) continue;
          if (items.length === 0) {
            result._sum[field] = null;
          } else {
            result._sum[field] = items.reduce((acc, item) => acc + (Number(item[field]) || 0), 0);
          }
        }
      }
      return result;
    },
  };
}

export function createMockPrisma(seed?: Partial<MockStore>): MockPrismaClient {
  const store: MockStore = {
    operators: [...(seed?.operators ?? [])],
    subscriptionPayments: [...(seed?.subscriptionPayments ?? [])],
    passwordResetTokens: [...(seed?.passwordResetTokens ?? [])],
    users: [...(seed?.users ?? [])],
    routers: [...(seed?.routers ?? [])],
    plans: [...(seed?.plans ?? [])],
    sessions: [...(seed?.sessions ?? [])],
    payments: [...(seed?.payments ?? [])],
    voucherBatches: [...(seed?.voucherBatches ?? [])],
    vouchers: [...(seed?.vouchers ?? [])],
  };

  const client: any = {
    _store: store,
    _reset: () => {
      store.operators.length = 0;
      store.subscriptionPayments.length = 0;
      store.passwordResetTokens.length = 0;
      store.users.length = 0;
      store.routers.length = 0;
      store.plans.length = 0;
      store.sessions.length = 0;
      store.payments.length = 0;
      store.voucherBatches.length = 0;
      store.vouchers.length = 0;
    },
    operator: createModelDelegate('operators', store),
    subscriptionPayment: createModelDelegate('subscriptionPayments', store),
    passwordResetToken: createModelDelegate('passwordResetTokens', store),
    user: createModelDelegate('users', store),
    router: createModelDelegate('routers', store),
    plan: createModelDelegate('plans', store),
    session: createModelDelegate('sessions', store),
    payment: createModelDelegate('payments', store),
    voucherBatch: createModelDelegate('voucherBatches', store),
    voucher: createModelDelegate('vouchers', store),
    $transaction: async (fnOrArray: any) => {
      if (typeof fnOrArray === 'function') {
        return fnOrArray(client);
      }
      return Promise.all(fnOrArray);
    },
    $queryRaw: async () => [{ 1: 1 }],
    $connect: async () => {},
    $disconnect: async () => {},
  };

  return client as MockPrismaClient;
}
