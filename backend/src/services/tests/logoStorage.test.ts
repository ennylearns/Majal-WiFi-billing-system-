import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeLogoStorage, SupabaseLogoStorage } from '../logoStorage';

describe('LogoStorage', () => {
  test('SupabaseLogoStorage uploads to operator-logos bucket and returns public URL', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ Key: 'operator-logos/op-1/logo.png' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const storage = new SupabaseLogoStorage({
      supabaseUrl: 'https://demo.supabase.co/',
      serviceRoleKey: 'service-role-secret',
      fetchFn: mockFetch as typeof fetch,
    });

    const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const url = await storage.uploadLogo({
      operatorId: 'op-1',
      mimeType: 'image/png',
      buffer,
      filename: 'my-logo.png',
    });

    assert.equal(calls.length, 1);
    assert.match(
      calls[0].url,
      /^https:\/\/demo\.supabase\.co\/storage\/v1\/object\/operator-logos\/op-1\/.+\.png$/
    );
    assert.equal(calls[0].init?.method, 'POST');
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer service-role-secret');
    assert.equal(headers.apikey, 'service-role-secret');
    assert.equal(headers['Content-Type'], 'image/png');
    assert.equal(headers['x-upsert'], 'true');
    assert.match(
      url,
      /^https:\/\/demo\.supabase\.co\/storage\/v1\/object\/public\/operator-logos\/op-1\/.+\.png$/
    );
  });

  test('SupabaseLogoStorage uses apikey without Bearer header for sb_secret_ keys', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ Key: 'operator-logos/op-1/logo.png' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const storage = new SupabaseLogoStorage({
      supabaseUrl: 'https://demo.supabase.co',
      secretKey: 'sb_secret_example_123',
      fetchFn: mockFetch as typeof fetch,
    });

    await storage.uploadLogo({
      operatorId: 'op-1',
      mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    });

    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers.apikey, 'sb_secret_example_123');
    assert.equal(headers.Authorization, undefined);
  });

  test('SupabaseLogoStorage throws when configuration is missing', async () => {
    const storage = new SupabaseLogoStorage({
      supabaseUrl: '',
      serviceRoleKey: '',
    });

    await assert.rejects(
      () =>
        storage.uploadLogo({
          operatorId: 'op-1',
          mimeType: 'image/png',
          buffer: Buffer.from('abc'),
        }),
      /Supabase Storage is not configured/i
    );
  });

  test('SupabaseLogoStorage throws when Supabase returns non-OK status', async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ message: 'Bucket not found' }), {
        status: 404,
      });

    const storage = new SupabaseLogoStorage({
      supabaseUrl: 'https://demo.supabase.co',
      serviceRoleKey: 'service-role-secret',
      fetchFn: mockFetch as typeof fetch,
    });

    await assert.rejects(
      () =>
        storage.uploadLogo({
          operatorId: 'op-1',
          mimeType: 'image/webp',
          buffer: Buffer.from('webp'),
        }),
      /404/
    );
  });

  test('FakeLogoStorage records uploads and returns deterministic URL', async () => {
    const fake = new FakeLogoStorage();
    const url = await fake.uploadLogo({
      operatorId: 'op-42',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg></svg>'),
    });

    assert.equal(fake.uploads.length, 1);
    assert.equal(fake.uploads[0].operatorId, 'op-42');
    assert.equal(fake.uploads[0].mimeType, 'image/svg+xml');
    assert.match(url, /operator-logos\/op-42\/.*\.svg$/);
  });
});
