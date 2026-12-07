import { EmailSender, SendEmailInput } from '../services/emailSender';

export class FakeEmailSender implements EmailSender {
  public sentEmails: SendEmailInput[] = [];
  private nextError: Error | null = null;

  async sendEmail(input: SendEmailInput): Promise<void> {
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = null;
      throw err;
    }
    this.sentEmails.push(input);
  }

  failNext(error: Error): void {
    this.nextError = error;
  }

  clear(): void {
    this.sentEmails = [];
    this.nextError = null;
  }
}
