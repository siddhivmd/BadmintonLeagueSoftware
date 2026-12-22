import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Auction, Player, Prisma } from '../generated/prisma/client.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { pageArgs, Paginated } from '../common/http/pagination.js';
import { AuditService } from '../audit/audit.service.js';
import { assertInSetup } from '../auctions/auctions.service.js';
import { effectiveBasePrice } from '../auctions/rules.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { parseCsv } from './csv.js';
import { CreatePlayerDto, type BulkUpdatePlayersDto, type ListPlayersQueryDto, type UpdatePlayerDto } from './players.dto.js';

const CSV_COLUMNS = ['name', 'category', 'batch', 'mobile', 'gender', 'skillLevel', 'city', 'basePrice'] as const;

/** Mobile numbers and staff notes are private to staff; everything else about a player is public within the auction. */
const SOLD_TO = { soldTo: { select: { id: true, teamName: true } } } as const;

function present(p: Player & { soldTo?: { id: string; teamName: string } | null }, auction: Auction, viewer: AuthUser) {
  const out = { ...p, effectiveBasePrice: effectiveBasePrice(p, auction) };
  if (!isStaff(viewer)) {
    out.mobile = null;
    out.notes = null;
  }
  return out;
}

@Injectable()
export class PlayersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async list(auction: Auction, viewer: AuthUser, q: ListPlayersQueryDto) {
    const where: Prisma.PlayerWhereInput = {
      auctionId: auction.id,
      ...(q.category ? { category: q.category } : {}),
      ...(q.batch ? { batch: q.batch } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.missingPhoto === 'true' ? { photoUrl: null } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { city: { contains: q.search, mode: 'insensitive' } },
              ...(/^\d+$/.test(q.search) ? [{ number: Number(q.search) }] : []),
            ],
          }
        : {}),
    };
    const orderBy: Prisma.PlayerOrderByWithRelationInput[] = [{ [q.sort ?? 'number']: q.order ?? 'asc' }, { number: 'asc' }];
    const [rows, total] = await Promise.all([
      this.prisma.player.findMany({ where, orderBy, include: SOLD_TO, ...pageArgs(q) }),
      this.prisma.player.count({ where }),
    ]);
    return new Paginated(rows.map((p) => present(p, auction, viewer)), total, q.page, q.pageSize);
  }

  async get(auction: Auction, viewer: AuthUser, id: string) {
    return present(await this.prisma.player.findFirstOrThrow({ where: { id, auctionId: auction.id }, include: SOLD_TO }), auction, viewer);
  }

  async create(actor: AuthUser, auction: Auction, dto: CreatePlayerDto) {
    const player = await this.prisma.$transaction(async (tx) => {
      await this.assertOwnTeam(tx, auction.id, dto);
      const [p] = await this.insert(tx, auction.id, [dto]);
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'player.create',
        entityType: 'player',
        entityId: p.id,
        metadata: { name: p.name, category: p.category, batch: p.batch },
      });
      return p;
    });
    return present(player, auction, actor);
  }

  async update(actor: AuthUser, auction: Auction, id: string, dto: UpdatePlayerDto) {
    const player = await this.prisma.$transaction(async (tx) => {
      const current = await this.find(tx, auction.id, id);
      this.assertEditable(current, dto);
      await this.assertOwnTeam(tx, auction.id, dto);
      const updated = await tx.player.update({ where: { id }, data: dto });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'player.update',
        entityType: 'player',
        entityId: id,
        metadata: { changes: diff(current, dto) },
      });
      return updated;
    });
    return present(player, auction, actor);
  }

  async bulkUpdate(actor: AuthUser, auction: Auction, dto: BulkUpdatePlayersDto) {
    const { ids, ...data } = dto;
    if (!Object.keys(data).length) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Nothing to change' });
    return this.prisma.$transaction(async (tx) => {
      const players = await tx.player.findMany({ where: { auctionId: auction.id, id: { in: ids } } });
      if (players.length !== new Set(ids).size) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Some players were not found' });
      players.forEach((p) => this.assertEditable(p, data));
      const res = await tx.player.updateMany({ where: { id: { in: ids } }, data });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'player.bulk_update',
        entityType: 'player',
        metadata: { count: res.count, ...data },
      });
      return { updated: res.count };
    });
  }

  async remove(actor: AuthUser, auction: Auction, id: string) {
    assertInSetup(auction, 'The player list');
    const player = await this.prisma.$transaction(async (tx) => {
      const p = await this.find(tx, auction.id, id);
      await tx.player.delete({ where: { id } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'player.remove', entityType: 'player', entityId: id, metadata: { name: p.name } });
      return p;
    });
    await this.storage.remove(player.photoUrl);
    return { ok: true };
  }

  async setPhoto(actor: AuthUser, auction: Auction, id: string, file: Express.Multer.File | undefined) {
    const current = await this.find(this.prisma, auction.id, id);
    const url = await this.storage.saveImage(file, 'players');
    const player = await this.prisma.$transaction(async (tx) => {
      const p = await tx.player.update({ where: { id }, data: { photoUrl: url } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'player.photo', entityType: 'player', entityId: id });
      return p;
    });
    await this.storage.remove(current.photoUrl);
    return present(player, auction, actor);
  }

  /**
   * All-or-nothing CSV import. Every row is validated first; if any row is invalid nothing
   * is saved and the errors are returned with row numbers.
   */
  async importCsv(actor: AuthUser, auction: Auction, csv: string) {
    assertInSetup(auction, 'The player list');
    const rows = parseCsv(csv);
    if (rows.length < 2) throw new BadRequestException({ code: 'CSV_EMPTY', message: 'The file needs a header row and at least one player' });
    const header = rows[0].map((h) => h.trim());
    const missing = ['name', 'category', 'batch'].filter((c) => !header.includes(c));
    if (missing.length) {
      throw new BadRequestException({ code: 'CSV_HEADER', message: `Missing columns: ${missing.join(', ')}`, details: { expected: CSV_COLUMNS } });
    }

    const errors: string[] = [];
    const dtos: CreatePlayerDto[] = [];
    rows.slice(1).forEach((cells, i) => {
      const raw: Record<string, unknown> = {};
      header.forEach((h, idx) => {
        if (!(CSV_COLUMNS as readonly string[]).includes(h)) return;
        const v = (cells[idx] ?? '').trim();
        if (v === '') return;
        raw[h] = ['category', 'batch', 'gender', 'skillLevel'].includes(h) ? v.toUpperCase() : h === 'basePrice' ? Number(v) : v;
      });
      const dto = plainToInstance(CreatePlayerDto, raw);
      const errs = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
      if (errs.length) errors.push(`Row ${i + 2}: ${errs.flatMap((e) => Object.values(e.constraints ?? {})).join('; ')}`);
      dtos.push(dto);
    });
    const mobiles = dtos.map((d) => d.mobile).filter(Boolean);
    if (new Set(mobiles).size !== mobiles.length) errors.push('The same mobile number appears more than once');
    if (errors.length) throw new BadRequestException({ code: 'CSV_INVALID', message: `${errors.length} row(s) have errors. Nothing was imported.`, details: errors.slice(0, 50) });

    return this.prisma.$transaction(async (tx) => {
      const created = await this.insert(tx, auction.id, dtos);
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'player.import', entityType: 'player', metadata: { count: created.length } });
      return { imported: created.length };
    });
  }

  /** Numbers players sequentially per auction; the auction row lock prevents duplicate numbers. */
  private async insert(tx: Tx, auctionId: string, dtos: CreatePlayerDto[]) {
    await tx.$queryRaw`SELECT id FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;
    const max = await tx.player.aggregate({ where: { auctionId }, _max: { number: true } });
    let next = (max._max.number ?? 0) + 1;
    const created: Player[] = [];
    for (const dto of dtos) {
      try {
        // oxlint-disable-next-line typescript/no-misused-spread -- validated DTOs are plain data
        created.push(await tx.player.create({ data: { ...dto, auctionId, number: next++ } }));
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') {
          throw new ConflictException({ code: 'DUPLICATE_MOBILE', message: `A player with mobile ${dto.mobile} already exists` });
        }
        throw e;
      }
    }
    return created;
  }

  private async assertOwnTeam(tx: Tx, auctionId: string, dto: Pick<UpdatePlayerDto, 'ownTeamId'>) {
    if (dto.ownTeamId && !(await tx.owner.findFirst({ where: { id: dto.ownTeamId, auctionId }, select: { id: true } }))) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Choose a team from this auction' });
    }
  }

  private assertEditable(p: Player, dto: Partial<UpdatePlayerDto>) {
    const touchesAuctionFields = dto.category !== undefined || dto.batch !== undefined || dto.basePrice !== undefined || dto.status !== undefined;
    if (p.status === 'SOLD' && touchesAuctionFields) {
      throw new ConflictException({ code: 'PLAYER_SOLD', message: `${p.name} is already sold. Reverse the sale first to change category, batch, price or status.` });
    }
  }

  private async find(db: Pick<PrismaService, 'player'>, auctionId: string, id: string) {
    const p = await db.player.findFirst({ where: { id, auctionId } });
    if (!p) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Player not found' });
    return p;
  }
}

function diff(current: Player, dto: UpdatePlayerDto) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(dto)) {
    const from = current[k as keyof Player];
    if (v !== undefined && from !== v) changes[k] = { from, to: v };
  }
  return changes as Prisma.InputJsonObject;
}
