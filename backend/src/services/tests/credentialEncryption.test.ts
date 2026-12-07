import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  encryptCredentials,
  decryptCredentials,
  maskSecret,
} from '../credentialEncryption';

describe('credentialEncryption', () => {
  const originalEnv = process.env;
  const hexKey = crypto.randomBytes(32).toString('hex');

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      CREDENTIALS_ENCRYPTION_KEY: hexKey,
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  test('encrypts and decrypts gateway credentials round-trip using CREDENTIALS_ENCRYPTION_KEY', () => {
    const payload = {
      provider: 'PAYSTACK',
      secretKey: 'sk_live_super_secret_1234',
      publicKey: 'pk_live_public_5678',
    };

    const encrypted = encryptCredentials(payload);
    assert.equal(typeof encrypted, 'string');
    assert.ok(!encrypted.includes('sk_live_super_secret_1234'));
    assert.ok(!encrypted.includes('pk_live_public_5678'));

    const decrypted = decryptCredentials(encrypted);
    assert.deepEqual(decrypted, payload);
  });

  test('produces distinct ciphertexts for identical payloads due to random IV', () => {
    const payload = { apiKey: 'sk_live_abc1234' };
    const first = encryptCredentials(payload);
    const second = encryptCredentials(payload);
    assert.notEqual(first, second);
    assert.deepEqual(decryptCredentials(first), payload);
    assert.deepEqual(decryptCredentials(second), payload);
  });

  test('supports base64 and 32-byte utf8 keys', () => {
    const base64Key = crypto.randomBytes(32).toString('base64');
    process.env.CREDENTIALS_ENCRYPTION_KEY = base64Key;
    const encryptedB64 = encryptCredentials({ secret: 'val_b64' });
    assert.deepEqual(decryptCredentials(encryptedB64), { secret: 'val_b64' });

    process.env.CREDENTIALS_ENCRYPTION_KEY = '12345678901234567890123456789012';
    const encryptedUtf8 = encryptCredentials({ secret: 'val_utf8' });
    assert.deepEqual(decryptCredentials(encryptedUtf8), { secret: 'val_utf8' });
  });

  test('rejects tampered ciphertext or wrong decryption key', () => {
    const encrypted = encryptCredentials({ secretKey: 'sk_test_9999' });
    const parts = encrypted.split(':');
    assert.equal(parts.length, 4);
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${Buffer.from('tampered').toString('base64')}`;

    assert.throws(() => decryptCredentials(tampered));

    process.env.CREDENTIALS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    assert.throws(() => decryptCredentials(encrypted));
  });

  test('throws when CREDENTIALS_ENCRYPTION_KEY is missing or invalid length', () => {
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    assert.throws(() => encryptCredentials({ a: 'b' }), /CREDENTIALS_ENCRYPTION_KEY/);

    process.env.CREDENTIALS_ENCRYPTION_KEY = 'too-short';
    assert.throws(() => encryptCredentials({ a: 'b' }), /CREDENTIALS_ENCRYPTION_KEY/);
  });

  test('maskSecret returns isConfigured and last4 without exposing raw secret', () => {
    assert.deepEqual(maskSecret('sk_live_abcdef1234'), {
      isConfigured: true,
      last4: '1234',
      masked: '••••1234',
    });

    assert.deepEqual(maskSecret('abc'), {
      isConfigured: true,
      last4: 'abc',
      masked: '••••abc',
    });

    assert.deepEqual(maskSecret(''), {
      isConfigured: false,
      last4: null,
      masked: null,
    });

    assert.deepEqual(maskSecret(null), {
      isConfigured: false,
      last4: null,
      masked: null,
    });

    assert.deepEqual(maskSecret(undefined), {
      isConfigured: false,
      last4: null,
      masked: null,
    });
  });
});
