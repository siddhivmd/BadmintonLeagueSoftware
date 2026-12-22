import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, StreamableFile, type PipeTransform } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import { CurrentUser } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { FORMATS, render, type Format } from './render.js';
import { REPORT_KINDS, ReportsService, type ReportKind } from './reports.service.js';

export class ReportQueryDto {
  @ApiProperty({ enum: Object.keys(FORMATS), required: false, default: 'csv' })
  @IsOptional()
  @IsIn(Object.keys(FORMATS))
  format?: Format;
}

/** ASCII-only, filesystem-safe name: "demo-premier-auction-results-2026-12-21.pdf". */
export function reportFilename(auctionName: string, kind: string, format: Format, now = new Date()) {
  const slug =
    auctionName
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '-')
      .slice(0, 50) || 'auction';
  return `${slug}-${kind}-${now.toISOString().slice(0, 10)}.${FORMATS[format].ext}`;
}

/** Unknown report names are a 404, like any other missing resource. */
class ParseEnumPipeLike<T extends string> implements PipeTransform<string, T> {
  constructor(private readonly allowed: readonly T[]) {}
  transform(value: string): T {
    if (!(this.allowed as readonly string[]).includes(value)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Unknown report' });
    return value as T;
  }
}

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('auctions/:auctionId/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly access: AuctionAccessService,
  ) {}

  /** Downloads a report. Access: results, squads and pairs for anyone in the auction; ledger and registration show an owner only their own team; T-shirts for staff; activity for admins. */
  @Get(':report')
  @ApiProduces(...Object.values(FORMATS).map((f) => f.mime))
  async download(
    @CurrentUser() user: AuthUser,
    @Param('auctionId', ParseUUIDPipe) auctionId: string,
    @Param('report', new ParseEnumPipeLike(REPORT_KINDS)) kind: ReportKind,
    @Query() q: ReportQueryDto,
  ) {
    const { auction } = await this.access.assertCanView(user, auctionId);
    const format = q.format ?? 'csv';
    const report = await this.reports.build(kind, user, auction);
    const body = await render(report, format);
    return new StreamableFile(body, {
      type: FORMATS[format].mime,
      disposition: `attachment; filename="${reportFilename(auction.name, kind, format)}"`,
      length: body.length,
    });
  }
}

