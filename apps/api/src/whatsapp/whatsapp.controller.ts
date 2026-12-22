import { Body, Controller, ForbiddenException, Get, Headers, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, SetMetadata } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser, Public, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { pageArgs, Paginated, PaginationQueryDto } from '../common/http/pagination.js';
import { RAW_RESPONSE } from '../common/http/response.interceptor.js';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { validSignature } from './whatsapp.templates.js';
import { WhatsAppService } from './whatsapp.service.js';

@ApiTags('WhatsApp')
@ApiBearerAuth()
@Controller('auctions/:auctionId/whatsapp')
@Roles('ADMIN')
export class WhatsAppController {
  constructor(
    private readonly whatsapp: WhatsAppService,
    private readonly access: AuctionAccessService,
    private readonly prisma: PrismaService,
  ) {}

  /** The message log, newest first. Admin only: it holds phone numbers. */
  @Get('messages')
  async list(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Query() q: PaginationQueryDto) {
    await this.access.assertCanView(user, auctionId);
    const where = { auctionId };
    const [rows, total] = await Promise.all([
      this.prisma.whatsAppMessage.findMany({ where, orderBy: { createdAt: 'desc' }, include: { owner: { select: { teamName: true } } }, ...pageArgs(q) }),
      this.prisma.whatsAppMessage.count({ where }),
    ]);
    return new Paginated(rows, total, q.page, q.pageSize);
  }

  @Get('status')
  async status(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.access.assertCanView(user, auctionId);
    const [byStatus, owners] = await Promise.all([
      this.prisma.whatsAppMessage.groupBy({ by: ['status'], where: { auctionId }, _count: true }),
      this.prisma.owner.findMany({ where: { auctionId }, select: { mobile: true, whatsappOptIn: true } }),
    ]);
    return {
      mode: this.whatsapp.mode,
      counts: Object.fromEntries(byStatus.map((b) => [b.status, b._count])),
      owners: { total: owners.length, optedIn: owners.filter((o) => o.whatsappOptIn).length, withMobile: owners.filter((o) => o.mobile).length },
    };
  }

  @Post('reminder')
  async reminder(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.whatsapp.sendReminder(user, auction);
  }

  @Post('messages/:messageId/retry')
  @HttpCode(200)
  async retry(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('messageId', ParseUUIDPipe) messageId: string) {
    await this.access.assertCanView(user, auctionId);
    return this.whatsapp.retry(user, auctionId, messageId);
  }
}

/** Meta's webhook: subscription check (GET) and signed delivery receipts (POST). Live mode only. */
@Controller('webhooks/whatsapp')
@Public()
export class WhatsAppWebhookController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  private live() {
    const config = env().whatsapp;
    if (config.mode !== 'live') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found' });
    return config;
  }

  @Get()
  @ApiExcludeEndpoint()
  @SetMetadata(RAW_RESPONSE, true)
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string) {
    const config = this.live();
    if (mode !== 'subscribe' || token !== config.verifyToken || !/^[\w-]{1,100}$/.test(challenge ?? '')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Verification failed' });
    }
    return challenge;
  }

  @Post()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async receive(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') signature: string | undefined, @Body() body: unknown) {
    const config = this.live();
    if (!validSignature(req.rawBody, signature, config.appSecret)) throw new ForbiddenException({ code: 'BAD_SIGNATURE', message: 'Invalid signature' });
    const entries = (body as { entry?: { changes?: { value?: { statuses?: unknown[] } }[] }[] })?.entry ?? [];
    const statuses = entries.flatMap((e) => e.changes ?? []).flatMap((c) => (Array.isArray(c.value?.statuses) ? c.value.statuses : []));
    return { updated: await this.whatsapp.applyStatuses(statuses as never[]) };
  }
}
