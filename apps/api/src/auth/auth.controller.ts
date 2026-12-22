import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { env } from '../config/env.js';
import { CurrentUser, Public } from '../common/auth/decorators.js';
import type { AppRequest, AuthUser } from '../common/auth/types.js';
import { ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto.js';
import { AuthResult, AuthService, ClientInfo } from './auth.service.js';

export const REFRESH_COOKIE = 'sx_rt';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
// Cookie-authenticated endpoints also require this header. Browsers cannot add it on cross-site form posts (CSRF defence).
export const CSRF_HEADER = 'x-sx-csrf';

// Brute-force protection for credential endpoints (relaxed in automated tests).
const AUTH_THROTTLE = { default: { limit: env().isTest ? 10_000 : 10, ttl: 60_000 } };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    return this.session(res, await this.auth.login(dto, clientInfo(req)));
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    requireCsrfHeader(req);
    try {
      return this.session(res, await this.auth.refresh(readRefreshCookie(req), clientInfo(req)));
    } catch (e) {
      clearRefreshCookie(res);
      throw e;
    }
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    requireCsrfHeader(req);
    await this.auth.logout(readRefreshCookie(req));
    clearRefreshCookie(res);
    return { ok: true };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(202)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto);
    return { ok: true };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
    return { ok: true };
  }

  /** The refresh token goes only into an httpOnly cookie, never into the response body. */
  private session(res: Response, result: AuthResult) {
    res.cookie(REFRESH_COOKIE, result.refreshToken, {
      httpOnly: true,
      secure: env().isProd,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      expires: result.refreshExpiresAt,
    });
    return { user: result.user, accessToken: result.accessToken };
  }
}

function clientInfo(req: AppRequest): ClientInfo {
  return { ip: req.ip, userAgent: req.headers['user-agent'] };
}

function readRefreshCookie(req: AppRequest): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === 'string' ? value : undefined;
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
}

function requireCsrfHeader(req: AppRequest) {
  if (req.headers[CSRF_HEADER] !== '1') {
    throw new ForbiddenException({ code: 'CSRF_HEADER_MISSING', message: 'Missing required header' });
  }
}
