import { Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({ imports: [AuctionsModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
