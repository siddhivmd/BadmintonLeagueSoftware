import { Global, Module } from '@nestjs/common';
import { AuctionAccessService } from './auction-access.service.js';
import { AuctionsController } from './auctions.controller.js';
import { AuctionsService } from './auctions.service.js';

@Global()
@Module({
  controllers: [AuctionsController],
  providers: [AuctionsService, AuctionAccessService],
  exports: [AuctionAccessService, AuctionsService],
})
export class AuctionsModule {}
