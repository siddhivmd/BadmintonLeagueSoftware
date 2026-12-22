import { ConflictException, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { env } from '../config/env.js';
import { randomToken, sha256 } from '../common/crypto.js';
import type { UserRole } from '../generated/prisma/enums.js';
import type { Tx } from '../prisma/prisma.service.js';

const SETUP_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Admin-created accounts. The account starts with an unusable random password; the person
 * sets their own through a one-time setup link (same mechanism as password reset).
 */
@Injectable()
export class AccountsService {
  async createAccount(tx: Tx, input: { name: string; email: string; role: UserRole }) {
    const existing = await tx.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'An account with this email already exists' });
    return tx.user.create({
      data: {
        name: input.name,
        email: input.email,
        role: input.role,
        passwordHash: await argon2.hash(randomToken(32)),
      },
    });
  }

  /** Issues a fresh setup link. Any earlier unused link for the user stops working. */
  async issueSetupLink(tx: Tx, userId: string): Promise<string> {
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    const token = randomToken();
    await tx.passwordResetToken.create({
      data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SETUP_LINK_TTL_MS) },
    });
    return `${env().webOrigin}/reset-password?token=${token}&welcome=1`;
  }
}
