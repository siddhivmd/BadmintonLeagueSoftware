import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AutoPairDto, CreatePairDto, ListPairsQueryDto } from './pairs.dto.js';
import { PairsService } from './pairs.service.js';

@ApiTags('Pairs')
@ApiBearerAuth()
@Controller('auctions/:auctionId/pairs')
export class PairsController {
  constructor(
    private readonly pairs: PairsService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Query() q: ListPairsQueryDto) {
    await this.access.assertCanView(user, auctionId);
    return this.pairs.list(auctionId, q.ownerId);
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: CreatePairDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.pairs.create(user, auction, dto);
  }

  @Post('auto')
  async auto(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: AutoPairDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.pairs.auto(user, auction, dto);
  }

  @Delete(':pairId')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('pairId', ParseUUIDPipe) pairId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.pairs.remove(user, auction, pairId);
  }
}
