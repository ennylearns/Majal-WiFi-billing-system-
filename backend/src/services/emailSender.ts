import fs from 'node:fs';
import path from 'node:path';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailSender {
  sendEmail(input: SendEmailInput): Promise<void>;
}

export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailDeliveryError';
  }
}

export interface ResendEmailSenderConfig {
  apiKey?: string;
  fromEmail?: string;
}

const DEFAULT_FROM_EMAIL = 'Majal WiFi <noreply@majalhq.com>';

export class ResendEmailSender implements EmailSender {
  private readonly configProvider: () => ResendEmailSenderConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: ResendEmailSenderConfig | (() => ResendEmailSenderConfig) = () => ({
      apiKey: process.env.RESEND_API_KEY,
      fromEmail: process.env.RESEND_FROM_EMAIL,
    }),
    fetchImpl: typeof fetch = globalThis.fetch
  ) {
    this.configProvider = typeof config === 'function' ? config : () => config;
    this.fetchImpl = fetchImpl;
  }

  async sendEmail(input: SendEmailInput): Promise<void> {
    const config = this.configProvider();
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      throw new EmailDeliveryError('RESEND_API_KEY not configured');
    }
    const fromEmail = config.fromEmail?.trim() || DEFAULT_FROM_EMAIL;

    const response = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new EmailDeliveryError(
        `Resend API request failed with status ${response.status}${errorText ? `: ${errorText}` : ''}`
      );
    }
  }
}

function extractLinks(html: string, text?: string): string[] {
  const combined = `${html}\n${text ?? ''}`;
  const matches = combined.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  return Array.from(new Set(matches));
}

export function createEmailSender(env: NodeJS.ProcessEnv = process.env): EmailSender {
  if (env.MOCK_EMAIL === 'true') {
    const outboxPath = env.EMAIL_OUTBOX_PATH?.trim();
    return {
      async sendEmail(input: SendEmailInput): Promise<void> {
        if (outboxPath) {
          fs.mkdirSync(path.dirname(outboxPath), { recursive: true });
          const record = {
            to: input.to,
            subject: input.subject,
            html: input.html,
            ...(input.text ? { text: input.text } : {}),
            links: extractLinks(input.html, input.text),
            timestamp: new Date().toISOString(),
          };
          fs.appendFileSync(outboxPath, `${JSON.stringify(record)}\n`, 'utf8');
        }
        console.log(`[MockEmailSender] to=${input.to} subject=${input.subject}`);
      },
    };
  }
  return new ResendEmailSender(() => ({
    apiKey: env.RESEND_API_KEY,
    fromEmail: env.RESEND_FROM_EMAIL,
  }));
}

export default createEmailSender();
