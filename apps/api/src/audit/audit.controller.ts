import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/auth/decorators.js';
import { pageArgs, Paginated, PaginationQueryDto } from '../common/http/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';

@ApiTags('Audit')
@Controller('auctions/:auctionId/audit-logs')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('ADMIN')
  async list(@Param('auctionId', ParseUUIDPipe) auctionId: string, @Query() q: PaginationQueryDto) {
    const where = { auctionId };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q) }),
      this.prisma.auditLog.count({ where }),
    ]);
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => !!id))];
    const actors = await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } });
    const names = new Map(actors.map((a) => [a.id, a.name]));
    return new Paginated(
      rows.map((r) => ({ ...r, actorName: r.actorId ? (names.get(r.actorId) ?? null) : null })),
      total,
      q.page,
      q.pageSize,
    );
  }
}
