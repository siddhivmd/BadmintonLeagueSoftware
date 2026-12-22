import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Auction, Owner, User } from '../generated/prisma/client.js';
import type { TshirtSize } from '../generated/prisma/enums.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { AuditService } from '../audit/audit.service.js';
import { assertInSetup } from '../auctions/auctions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AccountsService } from '../users/accounts.service.js';
import type { CreateOwnerDto, OwnerSelfUpdateDto, UpdateOwnerDto } from './owners.dto.js';

const TSHIRT_ORDER: TshirtSize[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

type OwnerWithUser = Owner & { user: Pick<User, 'id' | 'name' | 'email' | 'isActive' | 'lastLoginAt'> };
const USER_FIELDS = { id: true, name: true, email: true, isActive: true, lastLoginAt: true } as const;

/** Staff see everything; the owner themself all but staff notes; other owners see only what the auction screen shows. */
export function presentOwner(o: OwnerWithUser, viewer: AuthUser) {
  if (isStaff(viewer)) return o;
  if (o.userId === viewer.id) return { ...o, notes: null };
  return {
    id: o.id,
    auctionId: o.auctionId,
    teamName: o.teamName,
    photoUrl: o.photoUrl,
    logoUrl: o.logoUrl,
    purse: o.purse,
    balance: o.balance,
    user: { name: o.user.name },
  };
}

@Injectable()
export class OwnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly storage: StorageService,
  ) {}

  async list(auctionId: string, viewer: AuthUser) {
    const owners = await this.prisma.owner.findMany({
      where: { auctionId },
      include: { user: { select: USER_FIELDS } },
      orderBy: { createdAt: 'asc' },
    });
    return owners.map((o) => presentOwner(o, viewer));
  }

  async create(actor: AuthUser, auction: Auction, dto: CreateOwnerDto) {
    assertInSetup(auction, 'Owners');
    return this.prisma.$transaction(async (tx) => {
      // An owner may take part in several auctions with one login.
      let user = await tx.user.findUnique({ where: { email: dto.email } });
      let setupUrl: string | null = null;
      if (user && user.role !== 'OWNER') {
        throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'This email belongs to a staff account' });
      }
      if (!user) {
        user = await this.accounts.createAccount(tx, { name: dto.name, email: dto.email, role: 'OWNER' });
        setupUrl = await this.accounts.issueSetupLink(tx, user.id);
      }
      const exists = await tx.owner.findUnique({ where: { auctionId_userId: { auctionId: auction.id, userId: user.id } } });
      if (exists) throw new ConflictException({ code: 'ALREADY_OWNER', message: 'This person is already an owner in this auction' });

      const owner = await tx.owner.create({
        data: {
          auctionId: auction.id,
          userId: user.id,
          teamName: dto.teamName,
          mobile: dto.mobile ?? null,
          purse: dto.purse ?? auction.defaultPurse,
          tshirtSize: dto.tshirtSize ?? null,
          tshirtQty: dto.tshirtQty ?? 1,
          whatsappOptIn: dto.whatsappOptIn ?? false,
          notes: dto.notes ?? null,
        },
        include: { user: { select: USER_FIELDS } },
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'owner.create',
        entityType: 'owner',
        entityId: owner.id,
        metadata: { teamName: owner.teamName, purse: owner.purse },
      });
      return { owner, setupUrl };
    });
  }

  async update(actor: AuthUser, auction: Auction, ownerId: string, dto: UpdateOwnerDto) {
    // Purse changes after the start go through audited ledger adjustments (Phase 2), not here.
    if (dto.purse !== undefined) assertInSetup(auction, 'The starting purse');
    return this.prisma.$transaction(async (tx) => {
      const current = await this.find(tx, auction.id, ownerId);
      const { name, ...ownerFields } = dto;
      if (name) await tx.user.update({ where: { id: current.userId }, data: { name } });
      const owner = await tx.owner.update({ where: { id: ownerId }, data: ownerFields, include: { user: { select: USER_FIELDS } } });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'owner.update',
        entityType: 'owner',
        entityId: ownerId,
        metadata: {
          fields: Object.keys(dto),
          ...(dto.purse !== undefined ? { purse: { from: current.purse, to: dto.purse } } : {}),
        },
      });
      return owner;
    });
  }

  /** The signed-in owner's own record in this auction. */
  async mine(user: AuthUser, auctionId: string) {
    const owner = await this.prisma.owner.findUnique({ where: { auctionId_userId: { auctionId, userId: user.id } } });
    if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'You are not an owner in this auction' });
    return owner;
  }

  async updateSelf(user: AuthUser, auction: Auction, dto: OwnerSelfUpdateDto) {
    const me = await this.mine(user, auction.id);
    return this.prisma.$transaction(async (tx) => {
      const owner = await tx.owner.update({
        where: { id: me.id },
        data: { mobile: dto.mobile, tshirtSize: dto.tshirtSize, tshirtQty: dto.tshirtQty, whatsappOptIn: dto.whatsappOptIn },
        include: { user: { select: USER_FIELDS } },
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: user.id,
        action: 'owner.self_update',
        entityType: 'owner',
        entityId: me.id,
        metadata: { fields: Object.keys(dto) },
      });
      return owner;
    });
  }

  /** Sizes and quantities to order. Owners with no size are listed, not guessed. */
  async tshirtReport(auctionId: string) {
    const owners = await this.prisma.owner.findMany({
      where: { auctionId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, teamName: true, tshirtSize: true, tshirtQty: true, user: { select: { name: true } } },
    });
    const bySize = TSHIRT_ORDER.map((size) => {
      const rows = owners.filter((o) => o.tshirtSize === size);
      return { size, quantity: rows.reduce((n, o) => n + o.tshirtQty, 0), owners: rows.length };
    }).filter((r) => r.owners > 0);
    return {
      bySize,
      totalQuantity: bySize.reduce((n, r) => n + r.quantity, 0),
      owners: owners.map((o) => ({ ownerId: o.id, teamName: o.teamName, ownerName: o.user.name, size: o.tshirtSize, quantity: o.tshirtQty })),
      missing: owners.filter((o) => !o.tshirtSize).map((o) => ({ ownerId: o.id, teamName: o.teamName, ownerName: o.user.name })),
    };
  }

  async remove(actor: AuthUser, auction: Auction, ownerId: string) {
    assertInSetup(auction, 'Owners');
    const owner = await this.prisma.$transaction(async (tx) => {
      const o = await this.find(tx, auction.id, ownerId);
      await tx.owner.delete({ where: { id: ownerId } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'owner.remove', entityType: 'owner', entityId: ownerId, metadata: { teamName: o.teamName } });
      return o;
    });
    await this.storage.remove(owner.photoUrl);
    return { ok: true };
  }

  async setPhoto(actor: AuthUser, auction: Auction, ownerId: string, file: Express.Multer.File | undefined) {
    const current = await this.find(this.prisma, auction.id, ownerId);
    const url = await this.storage.saveImage(file, 'owners');
    const owner = await this.prisma.$transaction(async (tx) => {
      const o = await tx.owner.update({ where: { id: ownerId }, data: { photoUrl: url }, include: { user: { select: USER_FIELDS } } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'owner.photo', entityType: 'owner', entityId: ownerId });
      return o;
    });
    await this.storage.remove(current.photoUrl);
    return owner;
  }

  async setupLink(actor: AuthUser, auction: Auction, ownerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const owner = await this.find(tx, auction.id, ownerId);
      const setupUrl = await this.accounts.issueSetupLink(tx, owner.userId);
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'owner.setup_link', entityType: 'owner', entityId: ownerId });
      return { setupUrl };
    });
  }

  private async find(db: Pick<PrismaService, 'owner'>, auctionId: string, ownerId: string) {
    const owner = await db.owner.findFirst({ where: { id: ownerId, auctionId } });
    if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Owner not found' });
    return owner;
  }
}
