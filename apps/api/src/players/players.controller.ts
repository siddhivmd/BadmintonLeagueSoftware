import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { MAX_IMAGE_BYTES } from '../storage/storage.service.js';
import { BulkUpdatePlayersDto, CreatePlayerDto, ImportPlayersDto, ListPlayersQueryDto, UpdatePlayerDto } from './players.dto.js';
import { PlayersService } from './players.service.js';

@ApiTags('Players')
@ApiBearerAuth()
@Controller('auctions/:auctionId/players')
export class PlayersController {
  constructor(
    private readonly players: PlayersService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Query() q: ListPlayersQueryDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.list(auction, user, q);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('id', ParseUUIDPipe) id: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.get(auction, user, id);
  }

  @Post()
  @Roles('ADMIN')
  async create(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: CreatePlayerDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.create(user, auction, dto);
  }

  @Post('import')
  @Roles('ADMIN')
  async import(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: ImportPlayersDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.importCsv(user, auction, dto.csv);
  }

  @Post('bulk-update')
  @Roles('ADMIN')
  async bulk(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: BulkUpdatePlayersDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.bulkUpdate(user, auction, dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlayerDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.update(user, auction, id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('id', ParseUUIDPipe) id: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.remove(user, auction, id);
  }

  @Post(':id/photo')
  @Roles('ADMIN')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  async photo(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.players.setPhoto(user, auction, id, file);
  }
}
