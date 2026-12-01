import { PrismaClient, Session, User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma as defaultPrisma } from '../database/db';
import defaultSessionService, {
  SessionService,
  UserSessionSummary,
  isValidMac,
  normalizeMac,
} from './sessionService';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const CUSTOMER_ROLE = 'CUSTOMER';
const DEFAULT_JWT_EXPIRES_IN = '7d';

export class AuthConfigurationError extends Error {
  constructor(message = 'JWT_SECRET not configured') {
    super(message);
    this.name = 'AuthConfigurationError';
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = 'Invalid credentials') {
    super(message);
    this.name = 'InvalidCredentialsError';
  }
}

export class InvalidTokenError extends Error {
  constructor(message = 'Invalid token') {
    super(message);
    this.name = 'InvalidTokenError';
  }
}

export class InactiveOrMissingUserError extends Error {
  constructor(message = 'Invalid or inactive user') {
    super(message);
    this.name = 'InactiveOrMissingUserError';
  }
}

export class UserNotFoundError extends Error {
  constructor(message = 'User not found') {
    super(message);
    this.name = 'UserNotFoundError';
  }
}

export interface UserAuthConfig {
  jwtSecret?: string;
  jwtExpiresIn?: string;
}

export type JwtConfigProvider = () => UserAuthConfig;

export type UserAuthConfigSource = UserAuthConfig | JwtConfigProvider;

export interface UserSessionCollaborator {
  listUserSessions(userId: string): Promise<UserSessionSummary[]>;
  terminateActiveSessions(userId: string): Promise<number>;
}

export interface AuthenticatedUser {
  id: string;
  email?: string | null;
  phone: string;
  role: string;
}

export interface AdminLoginInput {
  email: string;
  password: string;
}

export interface AdminLoginResult {
  user: {
    id: string;
    email: string | null;
    firstName: string | null;
    lastName: string | null;
    role: string;
  };
  token: string;
}

export interface CustomerLoginInput {
  phone: string;
}

export interface CustomerLoginResult {
  user: {
    id: string;
    phone: string;
    email: string | null;
    firstName: string | null;
    lastName: string | null;
  };
  token: string;
}

export interface UserProfile {
  id: string;
  email: string | null;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  createdAt: Date;
}

export interface UpdateProfileInput {
  firstName?: string;
  lastName?: string;
  email?: string;
}

export interface UpdatedUserProfile {
  id: string;
  email: string | null;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
}

export interface ListUsersInput {
  page?: number;
  limit?: number;
  search?: string;
}

export type UserListSession = Omit<Session, 'dataUsed'> & {
  dataUsed: number;
};

export type UserListItem = User & {
  sessions: UserListSession[];
  _count: {
    sessions: number;
    payments: number;
  };
};

export interface ListUsersResult {
  users: UserListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface TerminateUserSessionsResult {
  terminatedCount: number;
}

export interface ToggleUserActiveResult {
  isActive: boolean;
  user: User;
  terminatedCount: number;
}

export interface MacBinding {
  macAddress: string;
  lastSeen: Date;
  ipAddress?: string | null;
  routerId?: string | null;
}

interface MacBindingSourceRecord {
  macAddress: string | null;
  seenAt: Date;
  ipAddress?: string | null;
  routerId?: string | null;
  hasSessionMetadata: boolean;
}

interface MacBindingEntry {
  binding: MacBinding;
  latestSessionTime: number;
}

const defaultJwtConfigProvider: JwtConfigProvider = () => ({
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN,
});

const canonicalizeBindingMac = (macAddress: string | null | undefined): string | null => {
  if (!macAddress) return null;
  const trimmed = macAddress.trim();
  if (!trimmed) return null;
  return isValidMac(trimmed) ? normalizeMac(trimmed) : trimmed.toLowerCase();
};

export class UserAuthService {
  private readonly prisma: PrismaClient;
  protected readonly sessionCollaborator: UserSessionCollaborator;
  private readonly jwtConfigProvider: JwtConfigProvider;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    sessionCollaborator?: UserSessionCollaborator,
    config?: UserAuthConfigSource
  ) {
    this.prisma = prismaClient;
    this.sessionCollaborator =
      sessionCollaborator ??
      (prismaClient === defaultPrisma ? defaultSessionService : new SessionService(prismaClient));
    if (typeof config === 'function') {
      this.jwtConfigProvider = config;
    } else if (config) {
      const staticConfig: UserAuthConfig = {
        jwtSecret: config.jwtSecret,
        jwtExpiresIn: config.jwtExpiresIn,
      };
      this.jwtConfigProvider = () => staticConfig;
    } else {
      this.jwtConfigProvider = defaultJwtConfigProvider;
    }
  }

  private resolveJwtConfig(): { jwtSecret: string; jwtExpiresIn: string } {
    const resolved = this.jwtConfigProvider();
    if (!resolved.jwtSecret) {
      throw new AuthConfigurationError('JWT_SECRET not configured');
    }
    const jwtExpiresIn =
      resolved.jwtExpiresIn && resolved.jwtExpiresIn.trim() !== ''
        ? resolved.jwtExpiresIn
        : DEFAULT_JWT_EXPIRES_IN;
    return {
      jwtSecret: resolved.jwtSecret,
      jwtExpiresIn,
    };
  }

  private issueToken(userId: string): string {
    const { jwtSecret, jwtExpiresIn } = this.resolveJwtConfig();
    return jwt.sign({ userId }, jwtSecret, { expiresIn: jwtExpiresIn } as jwt.SignOptions);
  }

  async verifyToken(token: string): Promise<AuthenticatedUser> {
    const { jwtSecret } = this.resolveJwtConfig();

    let decoded: string | jwt.JwtPayload;
    try {
      decoded = jwt.verify(token, jwtSecret);
    } catch {
      throw new InvalidTokenError('Invalid token');
    }

    if (!decoded || typeof decoded === 'string' || typeof decoded.userId !== 'string') {
      throw new InvalidTokenError('Invalid token');
    }

    let user: {
      id: string;
      email: string | null;
      phone: string;
      role: string;
      isActive: boolean;
    } | null;

    try {
      user = await this.prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      });
    } catch {
      throw new InvalidTokenError('Invalid token');
    }

    if (!user || !user.isActive) {
      throw new InactiveOrMissingUserError('Invalid or inactive user');
    }

    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };
  }

  async adminLogin(input: AdminLoginInput): Promise<AdminLoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!user || !user.password || !ADMIN_ROLES.includes(user.role) || !user.isActive) {
      throw new InvalidCredentialsError('Invalid credentials');
    }

    const isValidPassword = await bcrypt.compare(input.password, user.password);
    if (!isValidPassword) {
      throw new InvalidCredentialsError('Invalid credentials');
    }

    const token = this.issueToken(user.id);

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      token,
    };
  }

  async customerLogin(input: CustomerLoginInput): Promise<CustomerLoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { phone: input.phone },
    });

    if (!user || !user.isActive || user.role !== CUSTOMER_ROLE) {
      throw new InactiveOrMissingUserError('User not found or inactive');
    }

    const token = this.issueToken(user.id);

    return {
      user: {
        id: user.id,
        phone: user.phone,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      token,
    };
  }

  async getProfile(userId: string): Promise<UserProfile | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
        createdAt: true,
      },
    });
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UpdatedUserProfile> {
    const data: UpdateProfileInput = {};
    if (input.firstName !== undefined) data.firstName = input.firstName;
    if (input.lastName !== undefined) data.lastName = input.lastName;
    if (input.email !== undefined) data.email = input.email;

    return this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        phone: true,
        firstName: true,
        lastName: true,
        role: true,
      },
    });
  }

  async listUsers(input: ListUsersInput = {}): Promise<ListUsersResult> {
    const page =
      input.page !== undefined && Number.isFinite(input.page) && input.page > 0
        ? Math.floor(input.page)
        : 1;
    const limit =
      input.limit !== undefined && Number.isFinite(input.limit) && input.limit > 0
        ? Math.floor(input.limit)
        : 20;
    const skip = (page - 1) * limit;
    const search = input.search?.trim();

    const where = search
      ? {
          OR: [
            { phone: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
            { firstName: { contains: search, mode: 'insensitive' as const } },
            { lastName: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {};

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          sessions: {
            where: { status: 'ACTIVE' },
            take: 1,
          },
          _count: {
            select: {
              sessions: true,
              payments: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const formattedUsers: UserListItem[] = users.map((user) => ({
      ...user,
      sessions: user.sessions.map((session) => ({
        ...session,
        dataUsed: Number(session.dataUsed),
      })),
    }));

    return {
      users: formattedUsers,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  private async requireUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UserNotFoundError('User not found');
    }
    return user;
  }

  async listUserSessions(userId: string): Promise<UserSessionSummary[]> {
    await this.requireUser(userId);
    return this.sessionCollaborator.listUserSessions(userId);
  }

  async terminateUserSessions(userId: string): Promise<TerminateUserSessionsResult> {
    await this.requireUser(userId);
    const terminatedCount = await this.sessionCollaborator.terminateActiveSessions(userId);
    return { terminatedCount };
  }

  async toggleUserActive(userId: string): Promise<ToggleUserActiveResult> {
    const user = await this.requireUser(userId);
    const nextIsActive = !user.isActive;

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { isActive: nextIsActive },
    });

    const terminatedCount = nextIsActive
      ? 0
      : await this.sessionCollaborator.terminateActiveSessions(userId);

    return {
      isActive: updatedUser.isActive,
      user: updatedUser,
      terminatedCount,
    };
  }

  private recordMacBinding(
    macMap: Map<string, MacBindingEntry>,
    source: MacBindingSourceRecord
  ): void {
    const mac = canonicalizeBindingMac(source.macAddress);
    if (!mac) return;

    const existing = macMap.get(mac);
    const sessionTime = source.hasSessionMetadata ? source.seenAt.getTime() : -Infinity;

    if (!existing) {
      macMap.set(mac, {
        binding: {
          macAddress: mac,
          lastSeen: source.seenAt,
          ...(source.hasSessionMetadata
            ? { ipAddress: source.ipAddress, routerId: source.routerId }
            : {}),
        },
        latestSessionTime: sessionTime,
      });
      return;
    }

    if (source.seenAt > existing.binding.lastSeen) {
      existing.binding.lastSeen = source.seenAt;
    }

    if (!source.hasSessionMetadata) {
      return;
    }

    if (sessionTime >= existing.latestSessionTime) {
      existing.latestSessionTime = sessionTime;
      existing.binding.ipAddress = source.ipAddress ?? existing.binding.ipAddress;
      existing.binding.routerId = source.routerId ?? existing.binding.routerId;
    } else {
      existing.binding.ipAddress = existing.binding.ipAddress ?? source.ipAddress;
      existing.binding.routerId = existing.binding.routerId ?? source.routerId;
    }
  }

  async getUserMacBindings(userId: string): Promise<MacBinding[]> {
    await this.requireUser(userId);

    const [sessions, payments] = await Promise.all([
      this.prisma.session.findMany({
        where: { userId, macAddress: { not: null } },
        orderBy: { startTime: 'desc' },
        select: {
          macAddress: true,
          startTime: true,
          ipAddress: true,
          routerId: true,
        },
      }),
      this.prisma.payment.findMany({
        where: { userId, macAddress: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: {
          macAddress: true,
          createdAt: true,
        },
      }),
    ]);

    const macMap = new Map<string, MacBindingEntry>();
    const sources: MacBindingSourceRecord[] = [
      ...sessions.map((s) => ({
        macAddress: s.macAddress,
        seenAt: s.startTime,
        ipAddress: s.ipAddress,
        routerId: s.routerId,
        hasSessionMetadata: true,
      })),
      ...payments.map((p) => ({
        macAddress: p.macAddress,
        seenAt: p.createdAt,
        hasSessionMetadata: false,
      })),
    ];

    for (const source of sources) {
      this.recordMacBinding(macMap, source);
    }

    return Array.from(macMap.values())
      .map((entry) => entry.binding)
      .sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime());
  }
}

export default new UserAuthService();
