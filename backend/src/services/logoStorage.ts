import crypto from 'crypto';

export const ALLOWED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

export type AllowedLogoMimeType = (typeof ALLOWED_LOGO_MIME_TYPES)[number];

export const MAX_LOGO_SIZE_BYTES = 1024 * 1024;

const MIME_TO_EXT: Record<AllowedLogoMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

export function normalizeLogoMimeType(mimeType: string): AllowedLogoMimeType | null {
  const normalized = mimeType.split(';')[0].trim().toLowerCase();
  if (normalized === 'image/jpg') {
    return 'image/jpeg';
  }
  if ((ALLOWED_LOGO_MIME_TYPES as readonly string[]).includes(normalized)) {
    return normalized as AllowedLogoMimeType;
  }
  return null;
}

export interface LogoUploadInput {
  operatorId: string;
  mimeType: string;
  buffer: Buffer;
  filename?: string;
}

export interface LogoStorage {
  uploadLogo(input: LogoUploadInput): Promise<string>;
}

export interface SupabaseLogoStorageOptions {
  supabaseUrl?: string;
  secretKey?: string;
  serviceRoleKey?: string;
  bucket?: string;
  fetchFn?: typeof fetch;
}

export class SupabaseLogoStorage implements LogoStorage {
  private readonly supabaseUrl: string;
  private readonly secretKey: string;
  private readonly bucket: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: SupabaseLogoStorageOptions = {}) {
    this.supabaseUrl = (options.supabaseUrl ?? process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
    this.secretKey =
      options.secretKey ??
      options.serviceRoleKey ??
      process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      '';
    this.bucket = options.bucket ?? 'operator-logos';
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async uploadLogo(input: LogoUploadInput): Promise<string> {
    if (!this.supabaseUrl || !this.secretKey) {
      throw new Error('Supabase Storage is not configured');
    }

    const normalizedMime = normalizeLogoMimeType(input.mimeType);
    if (!normalizedMime) {
      throw new Error('Unsupported logo format');
    }

    const ext = MIME_TO_EXT[normalizedMime];
    const objectPath = `${input.operatorId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const uploadUrl = `${this.supabaseUrl}/storage/v1/object/${this.bucket}/${objectPath}`;

    const headers: Record<string, string> = {
      apikey: this.secretKey,
      'Content-Type': normalizedMime,
      'x-upsert': 'true',
    };
    if (!this.secretKey.startsWith('sb_secret_')) {
      headers.Authorization = `Bearer ${this.secretKey}`;
    }

    const response = await this.fetchFn(uploadUrl, {
      method: 'POST',
      headers,
      body: new Uint8Array(input.buffer),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(
        `Supabase Storage upload failed with status ${response.status}${errorText ? `: ${errorText}` : ''}`
      );
    }

    return `${this.supabaseUrl}/storage/v1/object/public/${this.bucket}/${objectPath}`;
  }
}

export class FakeLogoStorage implements LogoStorage {
  public readonly uploads: Array<LogoUploadInput & { url: string }> = [];
  private counter = 0;

  async uploadLogo(input: LogoUploadInput): Promise<string> {
    this.counter += 1;
    const normalizedMime = normalizeLogoMimeType(input.mimeType);
    const ext = normalizedMime ? MIME_TO_EXT[normalizedMime] : 'bin';
    const url = `https://fake-storage.local/storage/v1/object/public/operator-logos/${input.operatorId}/logo-${this.counter}.${ext}`;
    this.uploads.push({ ...input, url });
    return url;
  }

  reset(): void {
    this.uploads.length = 0;
    this.counter = 0;
  }
}

const defaultLogoStorage = new SupabaseLogoStorage();
export default defaultLogoStorage;
