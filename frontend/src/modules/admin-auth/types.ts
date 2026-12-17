import type { User } from "../../types";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AdminAuthStorageRecord {
  token: string | null;
  userJson: string | null;
  lastVerifiedRaw: string | null;
}

export interface AdminAuthStorageWriteInput {
  token: string;
  userJson: string;
  lastVerifiedRaw: string;
}

export interface AdminAuthStorage {
  read(): AdminAuthStorageRecord;
  write(record: AdminAuthStorageWriteInput): void;
  clear(): void;
}

export interface AdminAuthClock {
  now(): number;
}

export interface AdminLoginCredentials {
  email: string;
  password: string;
}

export interface AdminLoginResult {
  user: User;
  token: string;
}

export interface AdminLoginOutcome {
  success: boolean;
  error?: string;
}

export interface OperatorSignupInput {
  businessName: string;
  email: string;
  phone: string;
  password: string;
}

export interface OperatorSignupResult {
  user: User;
  operator: {
    id: string;
    name: string;
    slug: string;
    subscriptionStatus: string;
    trialEndsAt: string | null;
  };
  token: string;
}

export interface AdminAuthActionOutcome {
  success: boolean;
  message?: string;
  error?: string;
}

export interface AdminAuthTransport {
  login(credentials: AdminLoginCredentials): Promise<AdminLoginResult>;
  getProfile(): Promise<User>;
  signup?(input: OperatorSignupInput): Promise<OperatorSignupResult>;
  forgotPassword?(email: string): Promise<{ message?: string }>;
  resetPassword?(
    token: string,
    password: string
  ): Promise<{ message?: string }>;
}

export interface AdminAuthSnapshot {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
}

export interface AdminAuthModuleOptions {
  transport: AdminAuthTransport;
  storage: AdminAuthStorage;
  clock: AdminAuthClock;
  verificationTtlMs?: number;
}

export interface AdminAuthModule {
  getSnapshot(): AdminAuthSnapshot;
  subscribe(listener: () => void): () => void;
  initialize(): Promise<void>;
  refreshProfile(): Promise<void>;
  login(email: string, password: string): Promise<AdminLoginOutcome>;
  signup(input: OperatorSignupInput): Promise<AdminLoginOutcome>;
  forgotPassword(email: string): Promise<AdminAuthActionOutcome>;
  resetPassword(
    token: string,
    password: string
  ): Promise<AdminAuthActionOutcome>;
  logout(): void;
  getToken(): string | null;
  handleUnauthorized(): void;
}
