import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const FORMAT_VERSION = 'v1';

export interface MaskedSecret {
  isConfigured: boolean;
  last4: string | null;
  masked: string | null;
}

export function resolveEncryptionKey(explicitKey?: string): Buffer {
  const raw = (explicitKey ?? process.env.CREDENTIALS_ENCRYPTION_KEY ?? '').trim();
  if (!raw) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY is not configured');
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  const utf8Buf = Buffer.from(raw, 'utf8');
  if (utf8Buf.length === 32) {
    return utf8Buf;
  }

  const base64Buf = Buffer.from(raw, 'base64');
  if (base64Buf.length === 32 && base64Buf.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) {
    return base64Buf;
  }

  throw new Error('CREDENTIALS_ENCRYPTION_KEY must be a 32-byte hex, base64, or utf8 key');
}

export function encryptCredentials(payload: Record<string, unknown>, encryptionKey?: string): string {
  const key = resolveEncryptionKey(encryptionKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    FORMAT_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

export function decryptCredentials<T = Record<string, unknown>>(
  ciphertext: string,
  encryptionKey?: string
): T {
  const key = resolveEncryptionKey(encryptionKey);
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new Error('Invalid encrypted credentials format');
  }

  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const encrypted = Buffer.from(parts[3], 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as T;
}

export function maskSecret(secret?: string | null): MaskedSecret {
  const trimmed = typeof secret === 'string' ? secret.trim() : '';
  if (!trimmed) {
    return {
      isConfigured: false,
      last4: null,
      masked: null,
    };
  }
  const last4 = trimmed.slice(-4);
  return {
    isConfigured: true,
    last4,
    masked: `••••${last4}`,
  };
}
