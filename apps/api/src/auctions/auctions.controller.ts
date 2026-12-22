import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AuctionAccessService } from './auction-access.service.js';
import { AuctionSettingsDto, CreateAuctionDto } from './auctions.dto.js';
import { AuctionsService } from './auctions.service.js';

@ApiTags('Auctions')
@ApiBearerAuth()
@Controller('auctions')
export class AuctionsController {
  constructor(
    private readonly auctions: AuctionsService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.auctions.list(user);
  }

  @Post()
  @Roles('ADMIN')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAuctionDto) {
    return this.auctions.create(user, dto);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return (await this.access.assertCanView(user, id)).auction;
  }

  @Patch(':id')
  @Roles('ADMIN')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AuctionSettingsDto) {
    return this.auctions.update(user, id, dto);
  }

  /** Counts plus every configuration / data check that decides whether the auction can start. */
  @Get(':id/readiness')
  @Roles('ADMIN', 'AUCTIONEER')
  async readiness(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { auction } = await this.access.assertCanView(user, id);
    return this.auctions.readiness(auction);
  }
}
