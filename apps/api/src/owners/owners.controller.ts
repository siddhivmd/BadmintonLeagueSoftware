import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { MAX_IMAGE_BYTES } from '../storage/storage.service.js';
import { CreateOwnerDto, OwnerSelfUpdateDto, UpdateOwnerDto } from './owners.dto.js';
import { OwnersService } from './owners.service.js';

@ApiTags('Owners')
@ApiBearerAuth()
@Controller('auctions/:auctionId/owners')
export class OwnersController {
  constructor(
    private readonly owners: OwnersService,
    private readonly access: AuctionAccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    await this.access.assertCanView(user, auctionId);
    return this.owners.list(auctionId, user);
  }

  @Get('tshirt-report')
  @Roles('ADMIN', 'AUCTIONEER')
  tshirts(@Param('auctionId', ParseUUIDPipe) auctionId: string) {
    return this.owners.tshirtReport(auctionId);
  }

  // "me" routes come before ":ownerId" so they are matched first.
  @Patch('me')
  @Roles('OWNER')
  async updateSelf(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: OwnerSelfUpdateDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.updateSelf(user, auction, dto);
  }

  @Post('me/photo')
  @Roles('OWNER')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  async selfPhoto(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    const me = await this.owners.mine(user, auctionId);
    return this.owners.setPhoto(user, auction, me.id, file);
  }

  @Post()
  @Roles('ADMIN', 'AUCTIONEER')
  async create(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: CreateOwnerDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.create(user, auction, dto);
  }

  @Patch(':ownerId')
  @Roles('ADMIN', 'AUCTIONEER')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('ownerId', ParseUUIDPipe) ownerId: string,
    @Body() dto: UpdateOwnerDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.update(user, auction, ownerId, dto);
  }

  @Delete(':ownerId')
  @Roles('ADMIN')
  async remove(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('ownerId', ParseUUIDPipe) ownerId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.remove(user, auction, ownerId);
  }

  @Post(':ownerId/photo')
  @Roles('ADMIN', 'AUCTIONEER')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  async photo(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('ownerId', ParseUUIDPipe) ownerId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.setPhoto(user, auction, ownerId, file);
  }

  @Post(':ownerId/setup-link')
  @Roles('ADMIN', 'AUCTIONEER')
  async setupLink(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Param('ownerId', ParseUUIDPipe) ownerId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.owners.setupLink(user, auction, ownerId);
  }
}
