import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AwardPrizeDto, CreatePrizeDto, UpdatePrizeDto } from './prizes.dto.js';
import { PrizesService } from './prizes.service.js';

@ApiTags('Prizes')
@ApiBearerAuth()
@Controller('auctions/:auctionId/prizes')
export class PrizesController {
  constructor(
    private readonly prizes: PrizesService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.access.assertCanView(user, auctionId);
    return this.prizes.list(auctionId);
  }

  @Post()
  @Roles('ADMIN')
  async create(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: CreatePrizeDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.prizes.create(user, auction, dto);
  }

  @Patch(':prizeId')
  @Roles('ADMIN')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('prizeId', ParseUUIDPipe) prizeId: string,
    @Body() dto: UpdatePrizeDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.prizes.update(user, auction, prizeId, dto);
  }

  @Post(':prizeId/award')
  @HttpCode(200)
  @Roles('ADMIN')
  async award(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('prizeId', ParseUUIDPipe) prizeId: string,
    @Body() dto: AwardPrizeDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.prizes.award(user, auction, prizeId, dto);
  }

  @Delete(':prizeId')
  @Roles('ADMIN')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('prizeId', ParseUUIDPipe) prizeId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.prizes.remove(user, auction, prizeId);
  }
}
