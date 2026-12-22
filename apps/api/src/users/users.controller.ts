import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/auth/decorators.js';
import type { AuthUser } from '../common/auth/types.js';
import { pageArgs, Paginated, PaginationQueryDto } from '../common/http/pagination.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccountsService } from './accounts.service.js';
import { CreateStaffDto, UpdateUserDto } from './users.dto.js';

const PUBLIC_USER = { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true } as const;

/** Admin-only account management (staff accounts, activation, setup links). */
@ApiTags('Users')
@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  /** Active owner logins, with details from their latest team, to add them to another auction. */
  @Get('owner-accounts')
  @Roles('ADMIN', 'AUCTIONEER')
  async ownerAccounts() {
    const users = await this.prisma.user.findMany({
      where: { role: 'OWNER', isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        owners: { orderBy: { createdAt: 'desc' }, take: 1, select: { teamName: true, mobile: true, tshirtSize: true, tshirtQty: true } },
        _count: { select: { owners: true } },
      },
    });
    return users.map(({ owners, _count, ...u }) => ({ ...u, auctions: _count.owners, latest: owners[0] ?? null }));
  }

  @Get()
  async list(@Query() q: PaginationQueryDto) {
    const where = q.search
      ? {
          OR: [
            { name: { contains: q.search, mode: 'insensitive' as const } },
            { email: { contains: q.search, mode: 'insensitive' as const } },
          ],
        }
      : {};
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: PUBLIC_USER, orderBy: [{ role: 'asc' }, { name: 'asc' }], ...pageArgs(q) }),
      this.prisma.user.count({ where }),
    ]);
    return new Paginated(items, total, q.page, q.pageSize);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateStaffDto) {
    return this.prisma.$transaction(async (tx) => {
      const user = await this.accounts.createAccount(tx, dto);
      const setupUrl = await this.accounts.issueSetupLink(tx, user.id);
      await this.audit.log(tx, { actorId: actor.id, action: 'user.create', entityType: 'user', entityId: user.id, metadata: { role: dto.role } });
      return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, setupUrl };
    });
  }

  @Patch(':id')
  update(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    if (id === actor.id && dto.isActive === false) {
      throw new ForbiddenException({ code: 'SELF_CHANGE', message: 'You cannot deactivate your own account' });
    }
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id }, data: dto, select: PUBLIC_USER });
      if (dto.isActive === false) {
        await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await this.audit.log(tx, { actorId: actor.id, action: 'user.update', entityType: 'user', entityId: id, metadata: { name: dto.name ?? null, isActive: dto.isActive ?? null } });
      return user;
    });
  }

  /** New one-time login link for someone who never set a password or lost it. */
  @Post(':id/setup-link')
  setupLink(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.user.findUniqueOrThrow({ where: { id } });
      const setupUrl = await this.accounts.issueSetupLink(tx, id);
      await this.audit.log(tx, { actorId: actor.id, action: 'user.setup_link', entityType: 'user', entityId: id });
      return { setupUrl };
    });
  }
}
