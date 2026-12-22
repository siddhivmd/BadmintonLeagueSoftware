import { Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service.js';
import { CurrentUser, Public, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { randomToken } from '../common/crypto.js';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LiveStateService } from './live-state.service.js';
import { DISPLAY_TOKEN, LiveGateway } from './live.gateway.js';

const linkFor = (token: string | null) => (token ? `${env().webOrigin}/display/${token}` : null);

/**
 * The big-screen view: a secret, read-only link (no login) that shows the public live state.
 * Staff create, change or remove the link; changing it cuts off screens using the old one.
 */
@ApiTags('Display')
@Controller()
export class DisplayController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly state: LiveStateService,
    private readonly gateway: LiveGateway,
  ) {}

  @Get('auctions/:auctionId/display-link')
  @ApiBearerAuth()
  @Roles('ADMIN', 'AUCTIONEER')
  async get(@Param('auctionId', ParseUUIDPipe) auctionId: string) {
    const a = await this.prisma.auction.findUnique({ where: { id: auctionId }, select: { displayToken: true } });
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
    return { url: linkFor(a.displayToken) };
  }

  /** Creates the link, or replaces it (old screens stop updating). */
  @Post('auctions/:auctionId/display-link')
  @HttpCode(200)
  @ApiBearerAuth()
  @Roles('ADMIN')
  async rotate(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    const token = randomToken();
    await this.prisma.$transaction(async (tx) => {
      const prev = await tx.auction.findUnique({ where: { id: auctionId }, select: { displayToken: true } });
      if (!prev) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
      await tx.auction.update({ where: { id: auctionId }, data: { displayToken: token } });
      await this.audit.log(tx, {
        auctionId,
        actorId: user.id,
        action: prev.displayToken ? 'display.rotate' : 'display.create',
        entityType: 'auction',
        entityId: auctionId,
      });
    });
    await this.gateway.dropDisplays(auctionId);
    return { url: linkFor(token) };
  }

  @Delete('auctions/:auctionId/display-link')
  @ApiBearerAuth()
  @Roles('ADMIN')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.auction.update({ where: { id: auctionId }, data: { displayToken: null } });
      await this.audit.log(tx, { auctionId, actorId: user.id, action: 'display.remove', entityType: 'auction', entityId: auctionId });
    });
    await this.gateway.dropDisplays(auctionId);
    return { url: null };
  }

  /** What the big screen loads first; afterwards it follows the socket. */
  @Get('display/:token')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async show(@Param('token') token: string) {
    const auction = DISPLAY_TOKEN.test(token)
      ? await this.prisma.auction.findUnique({ where: { displayToken: token }, select: { id: true, venue: true, scheduledAt: true } })
      : null;
    // Same answer for malformed and unknown tokens.
    if (!auction) throw new NotFoundException({ code: 'NOT_FOUND', message: 'This screen link is not valid. Ask the organiser for the current link.' });
    const [snapshot, squads] = await Promise.all([this.state.snapshot(auction.id), this.state.squads(auction.id)]);
    return { venue: auction.venue, snapshot, squads };
  }
}
