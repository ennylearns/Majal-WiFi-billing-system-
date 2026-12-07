import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ResendEmailSender, EmailDeliveryError } from '../emailSender';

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
