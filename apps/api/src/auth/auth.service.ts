import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { env } from '../config/env.js';
import { randomToken, sha256 } from '../common/crypto.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService, Tx } from '../prisma/prisma.service.js';
import type { User } from '../generated/prisma/client.js';
import type { ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto.js';

export interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export type PublicUser = Pick<User, 'id' | 'email' | 'name' | 'role'>;

export function toPublicUser(u: User): PublicUser {
  return { id: u.id, email: u.email, name: u.name, role: u.role };
}

const INVALID_CREDENTIALS = { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' };
const INVALID_REFRESH = { code: 'REFRESH_INVALID', message: 'Session expired, please sign in again' };
const RESET_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  // Used to keep login timing similar whether or not the email exists.
  private readonly dummyHash = argon2.hash('timing-equaliser-not-a-password');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto, client: ClientInfo): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await argon2.verify(await this.dummyHash, dto.password);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    const ok = await argon2.verify(user.passwordHash, dto.password);
    if (!ok || !user.isActive) throw new UnauthorizedException(INVALID_CREDENTIALS);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.issueSession(this.prisma, user, client);
  }

  /**
   * Rotates the refresh token. Presenting an already-rotated token is treated as theft:
   * the whole token family is revoked and the user must sign in again.
   */
  async refresh(rawToken: string | undefined, client: ClientInfo): Promise<AuthResult> {
    if (!rawToken) throw new UnauthorizedException(INVALID_REFRESH);
    const tokenHash = sha256(rawToken);

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
      if (!current) return null;
      if (current.revokedAt) {
        await tx.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return null;
      }
      if (current.expiresAt <= new Date() || !current.user.isActive) return null;
      // Conditional update guards against two concurrent refreshes with the same token.
      const claimed = await tx.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (claimed.count !== 1) return null;
      return this.issueSession(tx, current.user, client, current.familyId);
    });
    if (!result) throw new UnauthorizedException(INVALID_REFRESH);
    return result;
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** The signed-in user plus the auctions they take part in as an owner. */
  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const owners = await this.prisma.owner.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, teamName: true, auction: { select: { id: true, name: true, stage: true } } },
    });
    return { user: toPublicUser(user), owners };
  }

  /** Always succeeds so the endpoint cannot be used to discover registered emails. */
  async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user || !user.isActive) return;
    const token = randomToken();
    // Only the newest link works: an older one that leaked is useless after a new request.
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) } }),
    ]);
    // Not awaited, so response time does not reveal whether the email is registered.
    void this.mail
      .send({
        to: user.email,
        subject: 'Reset your ShuttleX password',
        text: `Reset your password (valid for 1 hour): ${env().webOrigin}/reset-password?token=${token}`,
      })
      .catch((e: Error) => this.logger.error(`Reset email failed: ${e.message}`));
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const passwordHash = await argon2.hash(dto.password);
    const ok = await this.prisma.$transaction(async (tx) => {
      const record = await tx.passwordResetToken.findUnique({ where: { tokenHash: sha256(dto.token) } });
      if (!record || record.usedAt || record.expiresAt <= new Date()) return false;
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      // Sign out every existing session.
      await tx.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(tx, {
        actorId: record.userId,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: record.userId,
      });
      return true;
    });
    if (!ok) throw new BadRequestException({ code: 'RESET_TOKEN_INVALID', message: 'This reset link is invalid or has expired' });
  }

  private async issueSession(db: Tx, user: User, client: ClientInfo, familyId?: string): Promise<AuthResult> {
    const { jwtAccessSecret, jwtAccessTtlSeconds, refreshTokenTtlDays } = env();
    const refreshToken = randomToken(48);
    const refreshExpiresAt = new Date(Date.now() + refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    await db.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        familyId: familyId ?? randomUUID(),
        expiresAt: refreshExpiresAt,
        ip: client.ip?.slice(0, 64),
        userAgent: client.userAgent?.slice(0, 300),
      },
    });
    const accessToken = await this.jwt.signAsync(
      { sub: user.id },
      { secret: jwtAccessSecret, expiresIn: jwtAccessTtlSeconds },
    );
    return { user: toPublicUser(user), accessToken, refreshToken, refreshExpiresAt };
  }
}
