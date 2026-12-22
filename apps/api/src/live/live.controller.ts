import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AdjustPurseDto, BidDto, ChooseLotDto, LedgerQueryDto, OpenLotDto, StartAuctionDto, UndoSaleDto } from './live.dto.js';
import { LiveStateService } from './live-state.service.js';
import { LiveService } from './live.service.js';

/** Every action answers with the new live snapshot (also pushed to the auction's socket room). */
@ApiTags('Live auction')
@ApiBearerAuth()
@Controller('auctions/:auctionId')
export class LiveController {
  constructor(
    private readonly live: LiveService,
    private readonly state: LiveStateService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get('live')
  async snapshot(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.access.assertCanView(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  /** Each team's bought players, spend and what it still needs. */
  @Get('squads')
  async squads(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.access.assertCanView(user, auctionId);
    return this.state.squads(auctionId);
  }

  @Post('live/start')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async start(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: StartAuctionDto) {
    await this.live.start(user, auctionId, dto);
    return this.state.snapshot(auctionId);
  }

  @Post('live/next')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async next(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: OpenLotDto) {
    await this.live.openLot(user, auctionId, dto);
    return this.state.snapshot(auctionId);
  }

  /** Elite wheel: gives the next Elite player to a random team (or to the team they own). */
  @Post('live/spin')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async spin(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.spin(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  /** Owners-choose: the owner whose turn it is (or staff for them) picks Elite, Normal or a pair. */
  @Post('live/choose')
  @HttpCode(200)
  async choose(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: ChooseLotDto) {
    await this.live.choose(user, auctionId, dto);
    return this.state.snapshot(auctionId);
  }

  /** Owners bid for their own team; staff bid on behalf of a team (ownerId). */
  @Post('live/bid')
  @HttpCode(200)
  async bid(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: BidDto) {
    await this.live.bid(user, auctionId, dto);
    return this.state.snapshot(auctionId);
  }

  @Post('live/undo-bid')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async undoBid(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.undoBid(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/sell')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async sell(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.sell(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/unsold')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async unsold(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.markUnsold(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/cancel')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async cancel(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.cancelLot(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/pause')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async pause(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.pause(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/resume')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async resume(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.resume(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/restart-timer')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async restartTimer(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.restartTimer(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('live/advance')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async advance(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.live.advanceStage(user, auctionId);
    return this.state.snapshot(auctionId);
  }

  @Post('players/:playerId/undo-sale')
  @HttpCode(200)
  @Roles('ADMIN', 'AUCTIONEER')
  async undoSale(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('playerId', ParseUUIDPipe) playerId: string,
    @Body() dto: UndoSaleDto,
  ) {
    await this.live.undoSale(user, auctionId, playerId, dto);
    return this.state.snapshot(auctionId);
  }

  @Get('purse/ledger')
  ledger(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Query() q: LedgerQueryDto) {
    return this.live.ledger(user, auctionId, q.ownerId);
  }

  @Post('purse/adjust')
  @HttpCode(200)
  @Roles('ADMIN')
  async adjust(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: AdjustPurseDto) {
    await this.live.adjustPurse(user, auctionId, dto);
    return this.state.snapshot(auctionId);
  }
}
