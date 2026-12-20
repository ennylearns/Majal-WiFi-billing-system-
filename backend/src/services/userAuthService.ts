import crypto from "crypto";
import { PrismaClient, Session, User } from "@prisma/client";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma as defaultPrisma } from "../database/db";
import defaultEmailSender, { EmailSender } from "./emailSender";
import defaultSubscriptionService, {
  EffectiveSubscriptionStatus,
  SubscriptionService,
} from "./subscriptionService";
import defaultSessionService, {
  SessionService,
  UserSessionSummary,
  isValidMac,
  normalizeMac,
} from "./sessionService";

const ADMIN_ROLES = ["OPERATOR", "PLATFORM_ADMIN"];
const DEFAULT_JWT_EXPIRES_IN = "7d";

export class AuthConfigurationError extends Error {
  constructor(message = "JWT_SECRET not configured") {
    super(message);
    this.name = "AuthConfigurationError";
  }
}

export class InvalidCredentialsError extends Error {
  constructor(message = "Invalid credentials") {
    super(message);
    this.name = "InvalidCredentialsError";
  }
}

export class InvalidTokenError extends Error {
  constructor(message = "Invalid token") {
    super(message);
    this.name = "InvalidTokenError";
  }
}

export class InactiveOrMissingUserError extends Error {
  constructor(message = "Invalid or inactive user") {
    super(message);
    this.name = "InactiveOrMissingUserError";
  }
}

export class UserNotFoundError extends Error {
  constructor(message = "User not found") {
    super(message);
    this.name = "UserNotFoundError";
  }
}

export class DuplicateEmailError extends Error {
  constructor(message = "Email already registered") {
    super(message);
    this.name = "DuplicateEmailError";
  }
}

export class InvalidResetTokenError extends Error {
  constructor(message = "Invalid or expired reset token") {
    super(message);
    this.name = "InvalidResetTokenError";
  }
}

export interface UserAuthConfig {
  jwtSecret?: string;
  jwtExpiresIn?: string;
  emailSender?: EmailSender;
  frontendUrl?: string;
  now?: () => Date;
}

export type JwtConfigProvider = () => UserAuthConfig;

export type UserAuthConfigSource = UserAuthConfig | JwtConfigProvider;

export interface AuthenticatedUser {
  id: string;
  email?: string | null;
  phone: string;
  role: string;
  operatorId: string | null;
}

export interface AdminLoginInput {
  email: string;
  password: string;
}

export interface AdminLoginResult {
  user: {
    id: string;
    email: string | null;
    role: string;
    operatorId: string | null;
    operatorName?: string;
    subscriptionStatus?: EffectiveSubscriptionStatus;
  };
  token: string;
}

export interface OperatorSignupInput {
  businessName: string;
  email: string;
  phone: string;
  password: string;
}

export interface OperatorSignupResult {
  user: {
    id: string;
    email: string | null;
    role: string;
    operatorId: string;
    operatorName: string;
  };
  operator: {
    id: string;
    name: string;
    slug: string;
    subscriptionStatus: string;
    trialEndsAt: Date | null;
  };
  token: string;
}

export interface UserProfile {
  id: string;
  email: string | null;
  phone: string;
  role: string;
  operatorId: string | null;
  operatorName?: string;
  subscriptionStatus?: EffectiveSubscriptionStatus;
  createdAt: Date;
}

export interface ListUsersInput {
  page?: number;
  limit?: number;
  search?: string;
  operatorId?: string;
}

export type UserListItem = User & {
  sessions: Session[];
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
  emailSender: defaultEmailSender,
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",
  now: () => new Date(),
});

const TRIAL_DURATION_DAYS = 7;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

function slugifyBusinessName(name: string): string {
  const normalized = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "operator";
}

function hashResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

const canonicalizeBindingMac = (
  macAddress: string | null | undefined
): string | null => {
  if (!macAddress) return null;
  const trimmed = macAddress.trim();
  if (!trimmed) return null;
  return isValidMac(trimmed) ? normalizeMac(trimmed) : trimmed.toLowerCase();
};

export class UserAuthService {
  private readonly prisma: PrismaClient;
  private readonly sessionService: SessionService;
  private readonly jwtConfigProvider: JwtConfigProvider;

  constructor(
    prismaClient: PrismaClient = defaultPrisma,
    sessionService?: SessionService,
    config?: UserAuthConfigSource
  ) {
    this.prisma = prismaClient;
    this.sessionService =
      sessionService ??
      (prismaClient === defaultPrisma
        ? defaultSessionService
        : new SessionService(prismaClient));
    if (typeof config === "function") {
      this.jwtConfigProvider = config;
    } else if (config) {
      const staticConfig: UserAuthConfig = {
        jwtSecret: config.jwtSecret,
        jwtExpiresIn: config.jwtExpiresIn,
        emailSender: config.emailSender,
        frontendUrl: config.frontendUrl,
        now: config.now,
      };
      this.jwtConfigProvider = () => staticConfig;
    } else {
      this.jwtConfigProvider = defaultJwtConfigProvider;
    }
  }

  private resolveJwtConfig(): { jwtSecret: string; jwtExpiresIn: string } {
    const resolved = this.jwtConfigProvider();
    if (!resolved.jwtSecret) {
      throw new AuthConfigurationError("JWT_SECRET not configured");
    }
    const jwtExpiresIn =
      resolved.jwtExpiresIn && resolved.jwtExpiresIn.trim() !== ""
        ? resolved.jwtExpiresIn
        : DEFAULT_JWT_EXPIRES_IN;
    return {
      jwtSecret: resolved.jwtSecret,
      jwtExpiresIn,
    };
  }

  private issueToken(user: {
    id: string;
    role: string;
    operatorId: string | null;
  }): string {
    const { jwtSecret, jwtExpiresIn } = this.resolveJwtConfig();
    return jwt.sign(
      { userId: user.id, role: user.role, operatorId: user.operatorId },
      jwtSecret,
      { expiresIn: jwtExpiresIn } as jwt.SignOptions
    );
  }

  async verifyToken(token: string): Promise<AuthenticatedUser> {
    const { jwtSecret } = this.resolveJwtConfig();

    let decoded: string | jwt.JwtPayload;
    try {
      decoded = jwt.verify(token, jwtSecret);
    } catch {
      throw new InvalidTokenError("Invalid token");
    }

    if (
      !decoded ||
      typeof decoded === "string" ||
      typeof decoded.userId !== "string"
    ) {
      throw new InvalidTokenError("Invalid token");
    }

    let user: {
      id: string;
      email: string | null;
      phone: string;
      role: string;
      operatorId: string | null;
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
          operatorId: true,
          isActive: true,
        },
      });
    } catch {
      throw new InvalidTokenError("Invalid token");
    }

    if (!user || !user.isActive) {
      throw new InactiveOrMissingUserError("Invalid or inactive user");
    }

    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      role: user.role,
      operatorId: user.operatorId ?? null,
    };
  }

  private async resolveOperatorContext(
    operatorId: string | null | undefined
  ): Promise<{
    operatorName?: string;
    subscriptionStatus?: EffectiveSubscriptionStatus;
  }> {
    if (!operatorId) {
      return {};
    }
    const subService =
      this.prisma === defaultPrisma
        ? defaultSubscriptionService
        : new SubscriptionService(this.prisma);
    const [operator, subscriptionStatus] = await Promise.all([
      this.prisma.operator
        .findUnique({
          where: { id: operatorId },
          select: { name: true },
        })
        .catch(() => null),
      subService.getEffectiveStatus(operatorId).catch(() => undefined),
    ]);
    return {
      ...(operator?.name ? { operatorName: operator.name } : {}),
      ...(subscriptionStatus ? { subscriptionStatus } : {}),
    };
  }

  async adminLogin(input: AdminLoginInput): Promise<AdminLoginResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (
      !user ||
      !user.password ||
      !ADMIN_ROLES.includes(user.role) ||
      !user.isActive
    ) {
      throw new InvalidCredentialsError("Invalid credentials");
    }

    const isValidPassword = await bcrypt.compare(input.password, user.password);
    if (!isValidPassword) {
      throw new InvalidCredentialsError("Invalid credentials");
    }

    const token = this.issueToken({
      id: user.id,
      role: user.role,
      operatorId: user.operatorId ?? null,
    });

    const operatorContext = await this.resolveOperatorContext(user.operatorId);

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        operatorId: user.operatorId ?? null,
        ...operatorContext,
      },
      token,
    };
  }

  async getProfile(userId: string): Promise<UserProfile | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        role: true,
        operatorId: true,
        createdAt: true,
      },
    });
    if (!user) {
      return null;
    }

    const operatorContext = await this.resolveOperatorContext(user.operatorId);

    return {
      ...user,
      ...operatorContext,
    };
  }

  async listUsers(input: ListUsersInput = {}): Promise<ListUsersResult> {
    const page =
      input.page !== undefined && Number.isFinite(input.page) && input.page > 0
        ? Math.floor(input.page)
        : 1;
    const limit =
      input.limit !== undefined &&
      Number.isFinite(input.limit) &&
      input.limit > 0
        ? Math.floor(input.limit)
        : 20;
    const skip = (page - 1) * limit;
    const search = input.search?.trim();

    const where: any = {};
    if (input.operatorId) {
      where.operatorId = input.operatorId;
    }
    if (search) {
      where.OR = [
        { phone: { contains: search, mode: "insensitive" as const } },
        { email: { contains: search, mode: "insensitive" as const } },
      ];
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          sessions: {
            where: { status: "ACTIVE" },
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

    return {
      users,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  private async requireUser(userId: string, operatorId?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || (operatorId && user.operatorId !== operatorId)) {
      throw new UserNotFoundError("User not found");
    }
    return user;
  }

  async listUserSessions(
    userId: string,
    operatorId?: string
  ): Promise<UserSessionSummary[]> {
    await this.requireUser(userId, operatorId);
    return this.sessionService.listUserSessions(userId);
  }

  async terminateUserSessions(
    userId: string,
    operatorId?: string
  ): Promise<TerminateUserSessionsResult> {
    await this.requireUser(userId, operatorId);
    const terminatedCount =
      await this.sessionService.terminateActiveSessions(userId);
    return { terminatedCount };
  }

  async toggleUserActive(
    userId: string,
    operatorId?: string
  ): Promise<ToggleUserActiveResult> {
    const user = await this.requireUser(userId, operatorId);
    const nextIsActive = !user.isActive;

    const updatedUser = await this.prisma.user.update({
      where: { id: userId },
      data: { isActive: nextIsActive },
    });

    const terminatedCount = nextIsActive
      ? 0
      : await this.sessionService.terminateActiveSessions(userId);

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
    const sessionTime = source.hasSessionMetadata
      ? source.seenAt.getTime()
      : -Infinity;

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
      existing.binding.ipAddress =
        source.ipAddress ?? existing.binding.ipAddress;
      existing.binding.routerId = source.routerId ?? existing.binding.routerId;
    } else {
      existing.binding.ipAddress =
        existing.binding.ipAddress ?? source.ipAddress;
      existing.binding.routerId = existing.binding.routerId ?? source.routerId;
    }
  }

  async getUserMacBindings(
    userId: string,
    operatorId?: string
  ): Promise<MacBinding[]> {
    await this.requireUser(userId, operatorId);

    const [sessions, payments] = await Promise.all([
      this.prisma.session.findMany({
        where: { userId, macAddress: { not: null } },
        orderBy: { startTime: "desc" },
        select: {
          macAddress: true,
          startTime: true,
          ipAddress: true,
          routerId: true,
        },
      }),
      this.prisma.payment.findMany({
        where: { userId, macAddress: { not: null } },
        orderBy: { createdAt: "desc" },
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

  private getCurrentDate(): Date {
    const config = this.jwtConfigProvider();
    return config.now ? config.now() : new Date();
  }

  private getEmailSender(): EmailSender {
    return this.jwtConfigProvider().emailSender ?? defaultEmailSender;
  }

  private getFrontendUrl(): string {
    return (
      this.jwtConfigProvider().frontendUrl ||
      process.env.FRONTEND_URL ||
      "http://localhost:3000"
    ).replace(/\/+$/, "");
  }

  private async generateUniqueOperatorSlug(
    tx: Pick<PrismaClient, "operator">,
    businessName: string
  ): Promise<string> {
    const baseSlug = slugifyBusinessName(businessName);
    let attempt = 0;
    while (true) {
      const candidate = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
      const existing = await tx.operator.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!existing) {
        return candidate;
      }
      attempt += 1;
    }
  }

  async operatorSignup(
    input: OperatorSignupInput
  ): Promise<OperatorSignupResult> {
    const email = input.email.trim().toLowerCase();
    const businessName = input.businessName.trim();
    const phone = input.phone.trim();

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      throw new DuplicateEmailError("Email already registered");
    }

    const now = this.getCurrentDate();
    const trialEndsAt = new Date(
      now.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000
    );
    const passwordHash = await bcrypt.hash(input.password, 10);

    const { operator, user } = await this.prisma.$transaction(async (tx) => {
      const slug = await this.generateUniqueOperatorSlug(tx, businessName);
      const createdOperator = await tx.operator.create({
        data: {
          name: businessName,
          slug,
          supportPhone: phone,
          subscriptionStatus: "TRIAL",
          trialEndsAt,
          maxRouters: 5,
          billingExempt: false,
        },
      });
      const createdUser = await tx.user.create({
        data: {
          operatorId: createdOperator.id,
          email,
          phone,
          password: passwordHash,
          role: "OPERATOR",
          isActive: true,
        },
      });
      return { operator: createdOperator, user: createdUser };
    });

    const token = this.issueToken({
      id: user.id,
      role: user.role,
      operatorId: operator.id,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        operatorId: operator.id,
        operatorName: operator.name,
      },
      operator: {
        id: operator.id,
        name: operator.name,
        slug: operator.slug,
        subscriptionStatus: operator.subscriptionStatus,
        trialEndsAt: operator.trialEndsAt,
      },
      token,
    };
  }

  async requestPasswordReset(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive || !ADMIN_ROLES.includes(user.role)) {
      return;
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(rawToken);
    const now = this.getCurrentDate();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const resetUrl = `${this.getFrontendUrl()}/reset-password?token=${rawToken}`;
    const emailSender = this.getEmailSender();
    await emailSender.sendEmail({
      to: normalizedEmail,
      subject: "Reset your Majal WiFi password",
      html: `<p>We received a request to reset your Majal WiFi password.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>`,
      text: `Reset your Majal WiFi password: ${resetUrl}\nThis link expires in 1 hour.`,
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      throw new InvalidResetTokenError("Invalid or expired reset token");
    }

    const tokenHash = hashResetToken(trimmedToken);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
      },
    });

    const now = this.getCurrentDate();
    if (
      !record ||
      record.usedAt !== null ||
      record.expiresAt.getTime() <= now.getTime()
    ) {
      throw new InvalidResetTokenError("Invalid or expired reset token");
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { password: passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });
    });
  }
}

export default new UserAuthService();
