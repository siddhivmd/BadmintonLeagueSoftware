import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Auction } from '../generated/prisma/client.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { feeStatus } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatMoney, type Report } from './render.js';

export const REPORT_KINDS = ['results', 'squads', 'pairs', 'ledger', 'registration', 'tshirts', 'activity'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Who may download what. Owners get only public data or their own team's private rows. */
export function canDownload(user: AuthUser, kind: ReportKind): boolean {
  if (kind === 'activity') return user.role === 'ADMIN';
  if (kind === 'tshirts') return isStaff(user);
  return true;
}

const STATUS_LABEL: Record<string, string> = { AVAILABLE: 'Available', SOLD: 'Sold', UNSOLD: 'Unsold', WITHDRAWN: 'Withdrawn' };
const title = (s: string | null | undefined) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : '');
const TSHIRT_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

/** Builds report models from the database. Rendering to CSV/XLSX/PDF is in render.ts. */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  build(kind: ReportKind, viewer: AuthUser, auction: Auction): Promise<Report> {
    if (!canDownload(viewer, kind)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot download this report' });
    switch (kind) {
      case 'results':
        return this.results(viewer, auction);
      case 'squads':
        return this.squads(auction);
      case 'pairs':
        return this.pairs(auction);
      case 'ledger':
        return this.ledger(viewer, auction);
      case 'registration':
        return this.registration(viewer, auction);
      case 'tshirts':
        return this.tshirts(auction);
      case 'activity':
        return this.activity(auction);
    }
  }

  /** Every player with the auction outcome. Mobile numbers only for staff. */
  private async results(viewer: AuthUser, auction: Auction): Promise<Report> {
    const players = await this.prisma.player.findMany({
      where: { auctionId: auction.id },
      orderBy: { number: 'asc' },
      select: {
        number: true,
        name: true,
        mobile: true,
        gender: true,
        skillLevel: true,
        category: true,
        batch: true,
        basePrice: true,
        status: true,
        soldPrice: true,
        soldAt: true,
        soldTo: { select: { teamName: true } },
      },
    });
    const base = (p: (typeof players)[number]) => p.basePrice ?? (p.category === 'ELITE' ? auction.eliteBasePrice : auction.normalBasePrice);
    const sold = players.filter((p) => p.status === 'SOLD');
    const staff = isStaff(viewer);
    return {
      title: 'Auction results',
      subtitle: auction.name,
      summary: [
        ['Players', String(players.length)],
        ['Sold', String(sold.length)],
        ['Unsold', String(players.filter((p) => p.status === 'UNSOLD').length)],
        ['Still in pool', String(players.filter((p) => p.status === 'AVAILABLE').length)],
        ['Total spent', formatMoney(sold.reduce((n, p) => n + (p.soldPrice ?? 0), 0))],
      ],
      columns: [
        { key: 'number', header: '#', type: 'number', width: 5 },
        { key: 'name', header: 'Player', width: 22 },
        ...(staff ? [{ key: 'mobile', header: 'Mobile', width: 14 }] : []),
        { key: 'gender', header: 'Gender', width: 9 },
        { key: 'skill', header: 'Skill', width: 12 },
        { key: 'category', header: 'Category', width: 9 },
        { key: 'batch', header: 'Batch', width: 6 },
        { key: 'base', header: 'Base price', type: 'money', width: 11 },
        { key: 'status', header: 'Status', width: 9 },
        { key: 'team', header: 'Team', width: 20 },
        { key: 'price', header: 'Sold for', type: 'money', width: 11 },
        { key: 'soldAt', header: 'Sold at', type: 'datetime', width: 16 },
      ],
      rows: players.map((p) => ({
        number: p.number,
        name: p.name,
        mobile: p.mobile,
        gender: title(p.gender),
        skill: title(p.skillLevel),
        category: title(p.category),
        batch: p.batch,
        base: base(p),
        status: STATUS_LABEL[p.status] ?? p.status,
        team: p.soldTo?.teamName ?? null,
        price: p.soldPrice,
        soldAt: p.soldAt,
      })),
    };
  }

  /** Squads by team. Purse figures are already public on the live screen. */
  private async squads(auction: Auction): Promise<Report> {
    const owners = await this.prisma.owner.findMany({
      where: { auctionId: auction.id },
      orderBy: { createdAt: 'asc' },
      select: {
        teamName: true,
        purse: true,
        balance: true,
        user: { select: { name: true } },
        players: { where: { status: 'SOLD' }, orderBy: { number: 'asc' }, select: { number: true, name: true, category: true, batch: true, soldPrice: true } },
      },
    });
    return {
      title: 'Team squads',
      subtitle: auction.name,
      summary: owners.map((o) => {
        const spent = o.players.reduce((n, p) => n + (p.soldPrice ?? 0), 0);
        return [o.teamName, `${o.players.length} players · spent ${formatMoney(spent)} · balance ${formatMoney(o.balance)}`] as [string, string];
      }),
      columns: [
        { key: 'team', header: 'Team', width: 20 },
        { key: 'owner', header: 'Owner', width: 18 },
        { key: 'number', header: '#', type: 'number', width: 5 },
        { key: 'name', header: 'Player', width: 22 },
        { key: 'category', header: 'Category', width: 9 },
        { key: 'batch', header: 'Batch', width: 6 },
        { key: 'price', header: 'Price', type: 'money', width: 11 },
      ],
      rows: owners.flatMap((o) =>
        o.players.map((p) => ({ team: o.teamName, owner: o.user.name, number: p.number, name: p.name, category: title(p.category), batch: p.batch, price: p.soldPrice })),
      ),
      groupBy: 'team',
    };
  }

  private async pairs(auction: Auction): Promise<Report> {
    const pairs = await this.prisma.pairEntry.findMany({
      where: { auctionId: auction.id },
      orderBy: [{ owner: { createdAt: 'asc' } }, { createdAt: 'asc' }],
      select: { name: true, owner: { select: { teamName: true } }, members: { select: { player: { select: { number: true, name: true } } } } },
    });
    const label = (p?: { number: number; name: string }) => (p ? `#${p.number} ${p.name}` : '');
    return {
      title: 'Doubles pairs',
      subtitle: auction.name,
      summary: [
        ['Pairs', String(pairs.length)],
        ['Limit per team', String(auction.maxPairsPerOwner)],
      ],
      columns: [
        { key: 'team', header: 'Team', width: 20 },
        { key: 'pair', header: 'Pair', width: 14 },
        { key: 'p1', header: 'Player 1', width: 24 },
        { key: 'p2', header: 'Player 2', width: 24 },
      ],
      rows: pairs.map((p, i, all) => {
        const players = p.members.map((m) => m.player).sort((a, b) => a.number - b.number);
        const n = all.slice(0, i + 1).filter((q) => q.owner.teamName === p.owner.teamName).length;
        return { team: p.owner.teamName, pair: p.name ?? `Pair ${n}`, p1: label(players[0]), p2: label(players[1]) };
      }),
      groupBy: 'team',
    };
  }

  /** Purse ledger. Owners get only their own team, and Row-Level Security enforces the same. */
  private async ledger(viewer: AuthUser, auction: Auction): Promise<Report> {
    const rows = await this.prisma.withUser(viewer, async (tx) => {
      let ownerId: string | undefined;
      if (!isStaff(viewer)) {
        const own = await tx.owner.findUnique({ where: { auctionId_userId: { auctionId: auction.id, userId: viewer.id } } });
        if (!own) throw new ForbiddenException({ code: 'NOT_PARTICIPANT', message: 'You are not part of this auction' });
        ownerId = own.id;
      }
      return tx.purseTransaction.findMany({
        where: { auctionId: auction.id, ...(ownerId ? { ownerId } : {}) },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true, type: true, amount: true, balanceAfter: true, reason: true, owner: { select: { teamName: true } }, player: { select: { number: true, name: true } } },
      });
    });
    return {
      title: isStaff(viewer) ? 'Purse ledger' : `Purse ledger · ${rows[0]?.owner.teamName ?? 'my team'}`,
      subtitle: auction.name,
      summary: [['Entries', String(rows.length)]],
      columns: [
        { key: 'at', header: 'When', type: 'datetime', width: 16 },
        { key: 'team', header: 'Team', width: 20 },
        { key: 'type', header: 'Type', width: 12 },
        { key: 'amount', header: 'Amount', type: 'money', width: 11 },
        { key: 'balance', header: 'Balance after', type: 'money', width: 12 },
        { key: 'player', header: 'Player', width: 22 },
        { key: 'reason', header: 'Reason', width: 26 },
      ],
      rows: rows.map((r) => ({
        at: r.createdAt,
        team: r.owner.teamName,
        type: title(r.type),
        amount: r.amount,
        balance: r.balanceAfter,
        player: r.player ? `#${r.player.number} ${r.player.name}` : null,
        reason: r.reason,
      })),
    };
  }

  /** Registration fees: staff see every team, an owner only their own. One row per payment. */
  private async registration(viewer: AuthUser, auction: Auction): Promise<Report> {
    const { owners, payments } = await this.prisma.withUser(viewer, async (tx) => {
      const owners = await tx.owner.findMany({
        where: { auctionId: auction.id, ...(isStaff(viewer) ? {} : { userId: viewer.id }) },
        orderBy: { createdAt: 'asc' },
        select: { id: true, teamName: true, user: { select: { name: true } } },
      });
      const payments = await tx.registrationPayment.findMany({
        where: { auctionId: auction.id, ownerId: { in: owners.map((o) => o.id) } },
        orderBy: { paidAt: 'asc' },
        select: { ownerId: true, amount: true, method: true, reference: true, paidAt: true, voidedAt: true, voidReason: true },
      });
      return { owners, payments };
    });
    const fee = auction.registrationFee;
    const teams = owners.map((o) => {
      const paid = payments.filter((p) => p.ownerId === o.id && !p.voidedAt).reduce((n, p) => n + p.amount, 0);
      return { ...o, paid, status: feeStatus(fee, paid) };
    });
    return {
      title: 'Registration fees',
      subtitle: auction.name,
      summary: [
        ['Fee per team', formatMoney(fee)],
        ['Collected', formatMoney(teams.reduce((n, t) => n + t.paid, 0))],
        ['Due', formatMoney(teams.reduce((n, t) => n + Math.max(0, fee - t.paid), 0))],
        ...teams.map((t) => [t.teamName, `${title(t.status)} · paid ${formatMoney(t.paid)}`] as [string, string]),
      ],
      columns: [
        { key: 'team', header: 'Team', width: 20 },
        { key: 'owner', header: 'Owner', width: 18 },
        { key: 'paidAt', header: 'Paid on', type: 'datetime', width: 16 },
        { key: 'amount', header: 'Amount', type: 'money', width: 11 },
        { key: 'method', header: 'Method', width: 12 },
        { key: 'reference', header: 'Reference', width: 18 },
        { key: 'state', header: 'Entry', width: 22 },
      ],
      rows: teams.flatMap((t) =>
        payments
          .filter((p) => p.ownerId === t.id)
          .map((p) => ({
            team: t.teamName,
            owner: t.user.name,
            paidAt: p.paidAt,
            amount: p.amount,
            method: title(p.method),
            reference: p.reference,
            state: p.voidedAt ? `Void: ${p.voidReason ?? ''}` : 'Valid',
          })),
      ),
      groupBy: 'team',
    };
  }

  private async tshirts(auction: Auction): Promise<Report> {
    const owners = await this.prisma.owner.findMany({
      where: { auctionId: auction.id },
      orderBy: { createdAt: 'asc' },
      select: { teamName: true, tshirtSize: true, tshirtQty: true, user: { select: { name: true } } },
    });
    const bySize = TSHIRT_ORDER.map((size) => [size, owners.filter((o) => o.tshirtSize === size).reduce((n, o) => n + o.tshirtQty, 0)] as const).filter(([, q]) => q > 0);
    const missing = owners.filter((o) => !o.tshirtSize);
    return {
      title: 'T-shirt sizes',
      subtitle: auction.name,
      summary: [
        ...bySize.map(([size, q]) => [`Size ${size}`, String(q)] as [string, string]),
        ['Total to order', String(bySize.reduce((n, [, q]) => n + q, 0))],
        ...(missing.length ? [['No size yet', missing.map((o) => o.teamName).join(', ')] as [string, string]] : []),
      ],
      columns: [
        { key: 'team', header: 'Team', width: 20 },
        { key: 'owner', header: 'Owner', width: 18 },
        { key: 'size', header: 'Size', width: 8 },
        { key: 'qty', header: 'Quantity', type: 'number', width: 9 },
      ],
      rows: owners.map((o) => ({ team: o.teamName, owner: o.user.name, size: o.tshirtSize ?? 'Not given', qty: o.tshirtSize ? o.tshirtQty : null })),
    };
  }

  /** Audit trail (admin only). Newest last so it reads as a timeline. */
  private async activity(auction: Auction): Promise<Report> {
    const rows = await this.prisma.auditLog.findMany({ where: { auctionId: auction.id }, orderBy: { createdAt: 'asc' }, take: 10000 });
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => !!id))];
    const actors = await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } });
    const names = new Map(actors.map((a) => [a.id, a.name]));
    return {
      title: 'Activity log',
      subtitle: auction.name,
      summary: [['Entries', String(rows.length)]],
      columns: [
        { key: 'at', header: 'When', type: 'datetime', width: 16 },
        { key: 'actor', header: 'By', width: 18 },
        { key: 'action', header: 'Action', width: 18 },
        { key: 'entity', header: 'Entity', width: 14 },
        { key: 'details', header: 'Details', width: 50 },
      ],
      rows: rows.map((r) => ({
        at: r.createdAt,
        actor: r.actorId ? (names.get(r.actorId) ?? 'Unknown') : 'System',
        action: r.action,
        entity: r.entityType,
        details: r.metadata ? JSON.stringify(r.metadata) : null,
      })),
    };
  }
}
