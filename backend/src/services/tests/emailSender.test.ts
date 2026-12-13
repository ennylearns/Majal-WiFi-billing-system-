import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEmailSender, ResendEmailSender, EmailDeliveryError } from '../emailSender';

describe('ResendEmailSender', () => {
  test('posts expected payload and authorization header to Resend API', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
    };

    const sender = new ResendEmailSender(
      {
        apiKey: 're_test_key',
        fromEmail: 'Majal WiFi <noreply@majalhq.com>',
      },
      fakeFetch
    );

    await sender.sendEmail({
      to: 'owner@isp.ng',
      subject: 'Reset your password',
      html: '<p>Click here</p>',
      text: 'Click here',
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal(calls[0].init.method, 'POST');
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer re_test_key');
    assert.equal(headers['Content-Type'], 'application/json');
    const body = JSON.parse(String(calls[0].init.body));
    assert.deepEqual(body, {
      from: 'Majal WiFi <noreply@majalhq.com>',
      to: ['owner@isp.ng'],
      subject: 'Reset your password',
      html: '<p>Click here</p>',
      text: 'Click here',
    });
  });

  test('throws EmailDeliveryError when Resend responds with non-2xx status', async () => {
    const fakeFetch: typeof fetch = async () => {
      return new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 });
    };

    const sender = new ResendEmailSender(
      { apiKey: 'bad_key', fromEmail: 'noreply@majalhq.com' },
      fakeFetch
    );

    await assert.rejects(
      () =>
        sender.sendEmail({
          to: 'owner@isp.ng',
          subject: 'Reset',
          html: '<p>Reset</p>',
        }),
      (err: unknown) => err instanceof EmailDeliveryError && err.message.includes('401')
    );
  });

  test('throws EmailDeliveryError when API key is not configured', async () => {
    const sender = new ResendEmailSender({ apiKey: '', fromEmail: 'noreply@majalhq.com' });

    await assert.rejects(
      () =>
        sender.sendEmail({
          to: 'owner@isp.ng',
          subject: 'Reset',
          html: '<p>Reset</p>',
        }),
      EmailDeliveryError
    );
  });
});

describe('createEmailSender', () => {
  test('writes JSONL with extracted links to EMAIL_OUTBOX_PATH when MOCK_EMAIL is true', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'majal-outbox-'));
    const outboxPath = path.join(tmpDir, 'nested', 'outbox.jsonl');
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('fetch should not be called in MOCK_EMAIL mode');
    };

    try {
      const sender = createEmailSender({
        MOCK_EMAIL: 'true',
        EMAIL_OUTBOX_PATH: outboxPath,
      });

      await sender.sendEmail({
        to: 'owner@isp.ng',
        subject: 'Reset your password',
        html: '<p>Reset at <a href="http://127.0.0.1:5192/reset-password?token=abc123">link</a></p>',
        text: 'Reset at http://127.0.0.1:5192/reset-password?token=abc123',
      });

      const lines = fs.readFileSync(outboxPath, 'utf8').trim().split('\n');
      assert.equal(lines.length, 1);
      const entry = JSON.parse(lines[0]);
      assert.equal(entry.to, 'owner@isp.ng');
      assert.equal(entry.subject, 'Reset your password');
      assert.ok(Array.isArray(entry.links));
      assert.ok(entry.links.includes('http://127.0.0.1:5192/reset-password?token=abc123'));
      assert.ok(typeof entry.timestamp === 'string' && entry.timestamp.length > 0);
    } finally {
      globalThis.fetch = originalFetch;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('skips network and outbox when MOCK_EMAIL is true without EMAIL_OUTBOX_PATH', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('fetch should not be called in MOCK_EMAIL mode');
    };

    try {
      const sender = createEmailSender({ MOCK_EMAIL: 'true' });
      await sender.sendEmail({
        to: 'owner@isp.ng',
        subject: 'Hello',
        html: '<p>Hi</p>',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('returns ResendEmailSender when MOCK_EMAIL is not true', () => {
    const sender = createEmailSender({ MOCK_EMAIL: 'false' });
    assert.ok(sender instanceof ResendEmailSender);
  });
});
