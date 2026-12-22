import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { RecordPaymentDto, VoidPaymentDto } from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Registration payments')
@ApiBearerAuth()
@Controller('auctions/:auctionId/registration')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly access: AuctionAccessService,
  ) {}

  /** Staff: every team. Owner: only their own team. */
  @Get()
  async summary(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.payments.summary(user, auction);
  }

  @Post('payments')
  @Roles('ADMIN')
  async record(@CurrentUser() user: AuthUser, @Param('auctionId', ParseUUIDPipe) auctionId: string, @Body() dto: RecordPaymentDto) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.payments.record(user, auction, dto);
  }

  @Post('payments/:paymentId/void')
  @HttpCode(200)
  @Roles('ADMIN')
  async void(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: VoidPaymentDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    return this.payments.void(user, auction, paymentId, dto);
  }
}
