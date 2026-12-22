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

const linkFor = (token: string | null) => (token ? `${env().webOrigin}/team/${token}` : null);
const notFound = (message: string) => new NotFoundException({ code: 'NOT_FOUND', message });

/**
 * View-only team links: an owner follows the auction for their team without signing in.
 * A link cannot bid or change anything, and shows only what every participant may see
 * (no contact details, notes or ledger). Admins create, replace and turn off links.
 */
@ApiTags('Team links')
@Controller()
export class TeamLinkController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly state: LiveStateService,
    private readonly gateway: LiveGateway,
  ) {}

  @Get('auctions/:auctionId/team-links')
  @ApiBearerAuth()
  @Roles('ADMIN')
  async list(@Param('auctionId', ParseUUIDPipe) auctionId: string) {
    const owners = await this.prisma.owner.findMany({
      where: { auctionId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, teamName: true, viewToken: true, user: { select: { name: true } } },
    });
    return owners.map((o) => ({ ownerId: o.id, teamName: o.teamName, ownerName: o.user.name, url: linkFor(o.viewToken) }));
  }

  /** Creates a link for every team that has none. Existing links keep working. */
  @Post('auctions/:auctionId/team-links')
  @HttpCode(200)
  @ApiBearerAuth()
  @Roles('ADMIN')
  async createMissing(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.prisma.$transaction(async (tx) => {
      const missing = await tx.owner.findMany({ where: { auctionId, viewToken: null }, select: { id: true, teamName: true } });
      for (const o of missing) {
        const { count } = await tx.owner.updateMany({ where: { id: o.id, viewToken: null }, data: { viewToken: randomToken() } });
        if (count) await this.audit.log(tx, { auctionId, actorId: user.id, action: 'team_link.create', entityType: 'owner', entityId: o.id, metadata: { teamName: o.teamName } });
      }
    });
    return this.list(auctionId);
  }

  /** Creates or replaces one team's link; the old link stops working at once. */
  @Post('auctions/:auctionId/owners/:ownerId/team-link')
  @HttpCode(200)
  @ApiBearerAuth()
  @Roles('ADMIN')
  async rotate(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('ownerId', ParseUUIDPipe) ownerId: string) {
    await this.setToken(user, auctionId, ownerId, randomToken());
    return this.list(auctionId);
  }

  @Delete('auctions/:auctionId/owners/:ownerId/team-link')
  @ApiBearerAuth()
  @Roles('ADMIN')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('ownerId', ParseUUIDPipe) ownerId: string) {
    await this.setToken(user, auctionId, ownerId, null);
    return this.list(auctionId);
  }

  /** What a team link loads first; afterwards it follows the socket. Many owners may share the venue's address. */
  @Get('team/:token')
  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  async show(@Param('token') token: string) {
    const owner = DISPLAY_TOKEN.test(token)
      ? await this.prisma.owner.findUnique({ where: { viewToken: token }, select: { id: true, auctionId: true, auction: { select: { venue: true } } } })
      : null;
    // Same answer for malformed and unknown tokens.
    if (!owner) throw notFound('This team link is not valid. Ask the organiser for the current link.');
    const [snapshot, squads] = await Promise.all([this.state.snapshot(owner.auctionId), this.state.squads(owner.auctionId)]);
    return { ownerId: owner.id, venue: owner.auction.venue, snapshot, squads };
  }

  private async setToken(user: AuthUser, auctionId: string, ownerId: string, viewToken: string | null) {
    await this.prisma.$transaction(async (tx) => {
      const prev = await tx.owner.findFirst({ where: { id: ownerId, auctionId }, select: { teamName: true, viewToken: true } });
      if (!prev) throw notFound('Owner not found');
      await tx.owner.update({ where: { id: ownerId }, data: { viewToken } });
      await this.audit.log(tx, {
        auctionId,
        actorId: user.id,
        action: !viewToken ? 'team_link.remove' : prev.viewToken ? 'team_link.rotate' : 'team_link.create',
        entityType: 'owner',
        entityId: ownerId,
        metadata: { teamName: prev.teamName },
      });
    });
    await this.gateway.dropTeam(auctionId, ownerId);
  }
}
