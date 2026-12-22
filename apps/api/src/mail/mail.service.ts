import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { env } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Outgoing email. No real provider is configured yet: in development the message is
 * logged so links (invites, password resets) can be used locally. In production the
 * body is never logged because it contains secrets. Swap in a provider here later.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');

  async send(message: MailMessage): Promise<void> {
    if (env().isProd) {
      this.logger.warn(`Mail provider not configured; dropped "${message.subject}"`);
      return;
    }
    this.logger.log(`To: ${message.to} | ${message.subject}\n${message.text}`);
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
