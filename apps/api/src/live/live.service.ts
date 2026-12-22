import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Auction, AuctionStage, Lot, Player } from '../generated/prisma/client.js';
import { AuctionsService } from '../auctions/auctions.service.js';
import { effectiveBasePrice, type IncrementTier } from '../auctions/rules.js';
import { AuditService } from '../audit/audit.service.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { bidBlocker, currentTurn, firstGrade, nextBidAmount, splitPrice } from './engine.js';
import type { AdjustPurseDto, BidDto, ChooseLotDto, OpenLotDto, StartAuctionDto, UndoSaleDto } from './live.dto.js';
import { LiveGateway } from './live.gateway.js';
import { loadSquads, loadWheel, poolWhere } from './live-state.service.js';
import { WhatsAppService } from '../whatsapp/whatsapp.service.js';

type LockedAuction = Auction & { currentLot: (Lot & { player: Player; secondPlayer: Player | null }) | null };

/** The players a lot sells: one, or two for a pair lot. */
const lotPlayers = (lot: { player: Player; secondPlayer: Player | null }) => (lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]);
const lotName = (lot: { player: Player; secondPlayer: Player | null }) => lotPlayers(lot).map((p) => p.name).join(' & ');

const conflict = (code: string, message: string) => new ConflictException({ code, message });

/** The stage after `stage`, given whether anyone is left for an unsold round. */
function nextStage(stage: AuctionStage, unsoldRound: boolean): AuctionStage {
  if (stage === 'ELITE') return 'NORMAL';
  if (stage === 'NORMAL') return unsoldRound ? 'UNSOLD_ROUND' : 'COMPLETED';
  return 'COMPLETED';
}

/**
 * Every live change runs in one transaction that locks the auction row, so bids, sales and
 * stage changes are applied strictly one at a time. Purse balances only change together with
 * a purse_transactions row.
 */
@Injectable()
export class LiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auctions: AuctionsService,
    private readonly gateway: LiveGateway,
    private readonly whatsapp: WhatsAppService,
  ) {}

  async start(actor: AuthUser, auctionId: string, dto: StartAuctionDto) {
    const auction = await this.prisma.auction.findUnique({ where: { id: auctionId } });
    if (!auction) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
    const { checks, counts } = await this.auctions.readiness(auction);
    const errors = checks.filter((c) => c.level === 'error');
    if (counts.owners < 2) throw conflict('NOT_READY', 'Add at least 2 owners before starting');
    if (errors.length && !(dto.overrideErrors && actor.role === 'ADMIN')) {
      throw new ConflictException({
        code: 'NOT_READY',
        message: actor.role === 'ADMIN' ? 'Fix the readiness errors or confirm starting anyway' : 'The auction has readiness errors; an admin must start it',
        details: errors,
      });
    }

    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.stage !== 'SETUP') throw conflict('ALREADY_STARTED', 'The auction has already started');
      const owners = await tx.owner.findMany({ where: { auctionId } });
      for (const o of owners) {
        await tx.owner.update({ where: { id: o.id }, data: { balance: o.purse } });
        await tx.purseTransaction.create({
          data: { auctionId, ownerId: o.id, type: 'OPENING', amount: o.purse, balanceAfter: o.purse, reason: 'Opening purse', createdById: actor.id },
        });
      }
      // Owners-choose runs one main round (stored as NORMAL) over every player.
      const hasElite = (await tx.player.count({ where: poolWhere(auctionId, 'ELITE')! })) > 0;
      const stage: AuctionStage = a.mode === 'CLASSIC' && hasElite ? 'ELITE' : 'NORMAL';
      await tx.auction.update({ where: { id: auctionId }, data: { stage, startedAt: new Date(), turnIndex: 0 } });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'auction.start',
        entityType: 'auction',
        entityId: auctionId,
        metadata: { stage, mode: a.mode, owners: owners.length, overriddenErrors: errors.map((e) => e.message) },
      });
    });
  }

  /** Puts the next player on the block. */
  async openLot(actor: AuthUser, auctionId: string, dto: OpenLotDto) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const pool = poolWhere(auctionId, a.stage, a.mode);
      if (!pool) throw conflict('NOT_LIVE', 'The auction is not running');
      if (a.currentLot) throw conflict('LOT_OPEN', `${lotName(a.currentLot)} is still on the block`);
      if (a.mode === 'OWNERS_CHOOSE' && a.stage === 'NORMAL') throw conflict('OWNERS_CHOOSE', 'In this auction the owner whose turn it is chooses the next lot');

      if (a.stage === 'ELITE' && a.eliteWheel) throw conflict('USE_WHEEL', 'Elite players are shared out with the wheel in this auction');

      let player: Player | null;
      if (dto.playerId) {
        if (a.stage !== 'ELITE') throw new BadRequestException({ code: 'RANDOM_ONLY', message: 'Players in this round are drawn at random' });
        player = await tx.player.findFirst({ where: { ...pool, id: dto.playerId } });
        if (!player) throw conflict('NOT_IN_POOL', 'That player is not waiting in this round');
      } else if (a.stage === 'ELITE') {
        player = await tx.player.findFirst({ where: pool, orderBy: { number: 'asc' } });
      } else {
        const waiting = await tx.player.findMany({ where: pool, select: { id: true, grade: true } });
        const ids = a.stage === 'NORMAL' ? firstGrade(waiting) : waiting;
        player = ids.length ? await tx.player.findUnique({ where: { id: ids[randomInt(ids.length)].id } }) : null;
      }
      if (!player) throw conflict('POOL_EMPTY', 'No players left in this round. Move to the next stage.');

      const lot = await tx.lot.create({
        data: { auctionId, playerId: player.id, stage: a.stage, basePrice: effectiveBasePrice(player, a), openedById: actor.id },
      });
      await tx.auction.update({
        where: { id: auctionId },
        data: { currentLotId: lot.id, timerEndsAt: new Date(Date.now() + a.countdownSeconds * 1000), pausedRemainingMs: null },
      });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.open',
        entityType: 'player',
        entityId: player.id,
        metadata: { lotId: lot.id, stage: a.stage, name: player.name, basePrice: lot.basePrice, picked: !!dto.playerId },
      });
    });
  }

  /**
   * Elite wheel: gives the next Elite player to a random team that has none yet, free of charge.
   * A player who owns a team goes straight to it. The draw is final here; screens only replay it.
   */
  async spin(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const wheel = await loadWheel(tx, a);
      if (!wheel) throw conflict('NO_WHEEL', 'The Elite wheel is not running');
      const player = wheel.next;
      if (!player) throw conflict('POOL_EMPTY', 'Every Elite player has a team. Move to the next stage.');
      const own = player.ownTeamId;
      if (!own && !wheel.ownerIds.length) throw conflict('NO_TEAM', 'Every team already has its Elite players');
      const ownerId = own ?? wheel.ownerIds[randomInt(wheel.ownerIds.length)];
      const owner = await tx.owner.findUniqueOrThrow({ where: { id: ownerId } });
      // Price 0: only the squad rules can refuse (e.g. two Elite players who own the same team).
      const blocker = bidBlocker({ ...a, enforcePurseReserve: false }, (await loadSquads(tx, auctionId))(ownerId), owner.balance, player, 0);
      if (blocker) throw new ConflictException({ code: blocker.code, message: `${owner.teamName} cannot take ${player.name}: ${blocker.message}` });

      const now = new Date();
      const lot = await tx.lot.create({
        data: { auctionId, playerId: player.id, stage: a.stage, basePrice: 0, finalPrice: 0, result: 'SOLD', winnerOwnerId: ownerId, wheelOwnerIds: wheel.ownerIds, openedById: actor.id, openedAt: now, closedAt: now },
      });
      await tx.purseTransaction.create({
        data: { auctionId, ownerId, type: 'PURCHASE', amount: 0, balanceAfter: owner.balance, playerId: player.id, lotId: lot.id, reason: own ? 'Elite: own team' : 'Elite wheel', createdById: actor.id },
      });
      await tx.player.update({ where: { id: player.id }, data: { status: 'SOLD', soldToOwnerId: ownerId, soldPrice: 0, soldAt: now } });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.wheel',
        entityType: 'player',
        entityId: player.id,
        metadata: { lotId: lot.id, name: player.name, ownerId, teamName: owner.teamName, ownTeam: !!own, wheelOwnerIds: wheel.ownerIds },
      });
      await this.whatsapp.enqueue(tx, { auctionId, ownerId, template: 'player_sold', params: { player: player.name, team: owner.teamName, price: 0, balance: owner.balance }, actorId: actor.id });
    });
  }

  /**
   * OWNERS_CHOOSE main round: the owner whose turn it is picks Elite or Normal (a random
   * player from that pool comes up) or names two players for a pair lot. Staff may choose for
   * the owner whose turn it is. The turn then passes to the next owner who can still buy.
   */
  async choose(actor: AuthUser, auctionId: string, dto: ChooseLotDto) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.mode !== 'OWNERS_CHOOSE') throw conflict('CLASSIC_MODE', 'In this auction the auctioneer brings up the players');
      if (a.stage !== 'NORMAL') throw conflict('NOT_CHOOSING', a.stage === 'UNSOLD_ROUND' ? 'Unsold players are drawn by the auctioneer' : 'The auction is not running');
      if (a.currentLot) throw conflict('LOT_OPEN', `${lotName(a.currentLot)} is still on the block`);

      const owners = await tx.owner.findMany({ where: { auctionId }, orderBy: { createdAt: 'asc' } });
      const squadOf = await loadSquads(tx, auctionId);
      const turn = currentTurn(owners.map((o) => squadOf(o.id)), a.turnIndex, a.maxPlayersPerOwner);
      if (turn === null) throw conflict('NO_TURN', 'Every squad is full. Move to the next stage.');
      const chooser = owners[turn];
      if (!isStaff(actor) && chooser.userId !== actor.id) throw new ForbiddenException({ code: 'NOT_YOUR_TURN', message: `It is ${chooser.teamName}'s turn to choose` });
      const squad = squadOf(chooser.id);

      let players: Player[];
      if (dto.pick === 'PAIR') {
        const ids = dto.playerIds ?? [];
        if (ids.length !== 2 || ids[0] === ids[1]) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Choose two different players for a pair' });
        players = await tx.player.findMany({ where: { auctionId, id: { in: ids }, status: 'AVAILABLE' } });
        if (players.length !== 2) throw conflict('NOT_IN_POOL', 'Both players must still be waiting to be auctioned');
        players.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
        // The team asking for a pair must be able to take it.
        const blocker = bidBlocker(a, squad, chooser.balance, players, players.reduce((n, p) => n + effectiveBasePrice(p, a), 0));
        if (blocker) throw new ConflictException({ code: blocker.code, message: `${chooser.teamName} cannot take this pair: ${blocker.message}` });
      } else {
        if (dto.playerIds?.length) throw new BadRequestException({ code: 'RANDOM_ONLY', message: 'Elite and Normal players are drawn at random' });
        if (dto.pick === 'ELITE' && squad.elite >= a.maxElitePerOwner) {
          throw conflict('ELITE_LIMIT', `${chooser.teamName} already has ${a.maxElitePerOwner} Elite player${a.maxElitePerOwner === 1 ? '' : 's'}. Choose Normal or a pair.`);
        }
        const ids = await tx.player.findMany({ where: { auctionId, status: 'AVAILABLE', category: dto.pick }, select: { id: true } });
        if (!ids.length) throw conflict('POOL_EMPTY', `No ${dto.pick === 'ELITE' ? 'Elite' : 'Normal'} players are left`);
        players = [await tx.player.findUniqueOrThrow({ where: { id: ids[randomInt(ids.length)].id } })];
      }

      const basePrice = players.reduce((n, p) => n + effectiveBasePrice(p, a), 0);
      const lot = await tx.lot.create({
        data: {
          auctionId,
          playerId: players[0].id,
          secondPlayerId: players[1]?.id ?? null,
          pick: dto.pick,
          pickedByOwnerId: chooser.id,
          stage: a.stage,
          basePrice,
          openedById: actor.id,
        },
      });
      await tx.auction.update({
        where: { id: auctionId },
        data: { currentLotId: lot.id, turnIndex: (turn + 1) % owners.length, timerEndsAt: new Date(Date.now() + a.countdownSeconds * 1000), pausedRemainingMs: null },
      });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.choose',
        entityType: 'player',
        entityId: players[0].id,
        metadata: { lotId: lot.id, pick: dto.pick, ownerId: chooser.id, teamName: chooser.teamName, name: players.map((p) => p.name).join(' & '), basePrice, onBehalf: isStaff(actor) },
      });
    });
  }

  async bid(actor: AuthUser, auctionId: string, dto: BidDto) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.roomBidding && !isStaff(actor)) throw new ForbiddenException({ code: 'ROOM_BIDDING', message: 'Bids are made in the room. The operator enters them.' });
      let ownerId: string;
      if (isStaff(actor)) {
        if (!dto.ownerId) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Choose the team to bid for' });
        ownerId = dto.ownerId;
      } else {
        const own = await tx.owner.findUnique({ where: { auctionId_userId: { auctionId, userId: actor.id } } });
        if (!own) throw new ForbiddenException({ code: 'NOT_PARTICIPANT', message: 'You are not part of this auction' });
        if (dto.ownerId && dto.ownerId !== own.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only bid for your own team' });
        ownerId = own.id;
      }
      const owner = await tx.owner.findFirst({ where: { id: ownerId, auctionId } });
      if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Team not found in this auction' });

      const lot = a.currentLot;
      if (!lot) throw conflict('NO_LOT', 'No player is on the block');
      // Room bidding has no clock: the auctioneer decides when a player is sold.
      if (!a.roomBidding && a.pausedRemainingMs !== null) throw conflict('PAUSED', 'Bidding is paused');
      if (!a.roomBidding && a.timerEndsAt && a.timerEndsAt.getTime() < Date.now()) throw conflict('TIMER_ENDED', 'Time is up for this player');
      if (lot.leaderOwnerId === ownerId) throw conflict('ALREADY_LEADING', `${owner.teamName} already has the highest bid`);

      const expected = nextBidAmount(lot, a.bidIncrements as unknown as IncrementTier[]);
      const jump = !!dto.jump && isStaff(actor) && dto.amount > expected;
      if (dto.amount !== expected && !jump) {
        throw new ConflictException({ code: 'BID_OUTDATED', message: `The next bid is ${expected}`, details: { nextBid: expected } });
      }
      const amount = dto.amount;
      const squad = (await loadSquads(tx, auctionId))(ownerId);
      const blocker = bidBlocker(a, squad, owner.balance, lotPlayers(lot), amount);
      if (blocker) throw new ConflictException({ code: blocker.code, message: `${owner.teamName}: ${blocker.message}` });

      await tx.bid.create({ data: { lotId: lot.id, ownerId, amount, placedById: actor.id } });
      await tx.lot.update({ where: { id: lot.id }, data: { currentBid: amount, leaderOwnerId: ownerId } });
      // A late bid extends the clock so others can respond.
      const minEnd = Date.now() + a.extensionSeconds * 1000;
      if (a.timerEndsAt && a.timerEndsAt.getTime() < minEnd) {
        await tx.auction.update({ where: { id: auctionId }, data: { timerEndsAt: new Date(minEnd) } });
      }
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.bid',
        entityType: 'player',
        entityId: lot.playerId,
        metadata: { lotId: lot.id, ownerId, teamName: owner.teamName, amount, onBehalf: isStaff(actor), jump },
      });
    });
  }

  /** Removes the latest bid (entered by mistake) and gives the lead back to the bid before it. */
  async undoBid(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const lot = a.currentLot;
      if (!lot) throw conflict('NO_LOT', 'No player is on the block');
      const [last, previous] = await tx.bid.findMany({ where: { lotId: lot.id }, orderBy: { amount: 'desc' }, take: 2, include: { owner: { select: { teamName: true } } } });
      if (!last) throw conflict('NO_BIDS', 'There is no bid to undo');
      await tx.bid.delete({ where: { id: last.id } });
      await tx.lot.update({ where: { id: lot.id }, data: { currentBid: previous?.amount ?? null, leaderOwnerId: previous?.ownerId ?? null } });
      // Give bidders time to react to the lower price.
      const minEnd = Date.now() + a.extensionSeconds * 1000;
      if (a.timerEndsAt && a.timerEndsAt.getTime() < minEnd) {
        await tx.auction.update({ where: { id: auctionId }, data: { timerEndsAt: new Date(minEnd) } });
      }
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.undo_bid',
        entityType: 'player',
        entityId: lot.playerId,
        metadata: { lotId: lot.id, ownerId: last.ownerId, teamName: last.owner.teamName, amount: last.amount, placedById: last.placedById, placedAt: last.createdAt.toISOString() },
      });
    });
  }

  /** Auctioneer confirms the sale to the highest bidder. */
  async sell(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const lot = a.currentLot;
      if (!lot) throw conflict('NO_LOT', 'No player is on the block');
      if (!lot.leaderOwnerId || lot.currentBid === null) throw conflict('NO_BIDS', 'Nobody has bid. Mark the player unsold instead.');
      const players = lotPlayers(lot);
      for (const p of players) {
        if (p.status !== 'AVAILABLE' && p.status !== 'UNSOLD') throw conflict('PLAYER_UNAVAILABLE', `${p.name} is ${p.status.toLowerCase()}`);
      }
      const price = lot.currentBid;
      const owner = await tx.owner.findUniqueOrThrow({ where: { id: lot.leaderOwnerId } });
      // Re-check: a purse adjustment or undone sale may have changed things since the bid.
      const blocker = bidBlocker(a, (await loadSquads(tx, auctionId))(owner.id), owner.balance, players, price);
      if (blocker) throw new ConflictException({ code: blocker.code, message: `${owner.teamName}: ${blocker.message}. Cancel this lot and reopen.` });

      const now = new Date();
      // A pair lot's price is split between its two players (ledger and player records).
      const prices = players.length === 2 ? splitPrice(price) : [price];
      let balance = owner.balance;
      for (const [i, p] of players.entries()) {
        balance -= prices[i];
        await tx.purseTransaction.create({
          data: { auctionId, ownerId: owner.id, type: 'PURCHASE', amount: -prices[i], balanceAfter: balance, playerId: p.id, lotId: lot.id, createdById: actor.id },
        });
        await tx.player.update({ where: { id: p.id }, data: { status: 'SOLD', soldToOwnerId: owner.id, soldPrice: prices[i], soldAt: now } });
      }
      await tx.owner.update({ where: { id: owner.id }, data: { balance } });
      await tx.lot.update({ where: { id: lot.id }, data: { result: 'SOLD', winnerOwnerId: owner.id, finalPrice: price, closedAt: now } });
      if (players.length === 2) {
        await tx.pairEntry.create({
          data: { auctionId, ownerId: owner.id, createdById: actor.id, members: { create: players.map((p) => ({ playerId: p.id })) } },
        });
      }
      await this.closeLot(tx, auctionId);
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.sell',
        entityType: 'player',
        entityId: lot.playerId,
        metadata: { lotId: lot.id, name: lotName(lot), ownerId: owner.id, teamName: owner.teamName, price, balanceAfter: balance, pair: players.length === 2 },
      });
      await this.whatsapp.enqueue(tx, { auctionId, ownerId: owner.id, template: 'player_sold', params: { player: lotName(lot), team: owner.teamName, price, balance }, actorId: actor.id });
    });
  }

  async markUnsold(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const lot = a.currentLot;
      if (!lot) throw conflict('NO_LOT', 'No player is on the block');
      if (lot.currentBid !== null) throw conflict('HAS_BIDS', 'There are bids. Sell to the highest bidder or cancel the player.');
      await tx.player.updateMany({ where: { id: { in: lotPlayers(lot).map((p) => p.id) } }, data: { status: 'UNSOLD' } });
      await tx.lot.update({ where: { id: lot.id }, data: { result: 'UNSOLD', closedAt: new Date() } });
      await this.closeLot(tx, auctionId);
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.unsold',
        entityType: 'player',
        entityId: lot.playerId,
        metadata: { lotId: lot.id, name: lotName(lot), stage: lot.stage },
      });
    });
  }

  /** Takes the player off the block without a result (e.g. opened by mistake); they stay in the pool. */
  async cancelLot(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const lot = a.currentLot;
      if (!lot) throw conflict('NO_LOT', 'No player is on the block');
      await tx.lot.update({ where: { id: lot.id }, data: { result: 'CANCELLED', closedAt: new Date() } });
      await this.closeLot(tx, auctionId);
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'lot.cancel',
        entityType: 'player',
        entityId: lot.playerId,
        metadata: { lotId: lot.id, name: lotName(lot), currentBid: lot.currentBid },
      });
    });
  }

  async pause(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (!a.currentLot || !a.timerEndsAt) throw conflict('NO_LOT', 'Nothing to pause');
      const remaining = Math.max(0, a.timerEndsAt.getTime() - Date.now());
      await tx.auction.update({ where: { id: auctionId }, data: { pausedRemainingMs: remaining, timerEndsAt: null } });
      await this.audit.log(tx, { auctionId, actorId: actor.id, action: 'lot.pause', entityType: 'auction', entityId: auctionId, metadata: { remainingMs: remaining } });
    });
  }

  async resume(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.pausedRemainingMs === null) throw conflict('NOT_PAUSED', 'Bidding is not paused');
      // Give bidders at least the extension time to react after a pause.
      const ms = Math.max(a.pausedRemainingMs, a.extensionSeconds * 1000);
      await tx.auction.update({ where: { id: auctionId }, data: { pausedRemainingMs: null, timerEndsAt: new Date(Date.now() + ms) } });
      await this.audit.log(tx, { auctionId, actorId: actor.id, action: 'lot.resume', entityType: 'auction', entityId: auctionId, metadata: { remainingMs: ms } });
    });
  }

  /** Restarts the full countdown for the player on the block. */
  async restartTimer(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (!a.currentLot) throw conflict('NO_LOT', 'No player is on the block');
      await tx.auction.update({
        where: { id: auctionId },
        data: { pausedRemainingMs: null, timerEndsAt: new Date(Date.now() + a.countdownSeconds * 1000) },
      });
      await this.audit.log(tx, { auctionId, actorId: actor.id, action: 'lot.restart_timer', entityType: 'auction', entityId: auctionId });
    });
  }

  /**
   * Elite → Normal → unsold round → completed. Players still waiting in the round being
   * closed are marked unsold, so they get their turn in the unsold round.
   */
  async advanceStage(actor: AuthUser, auctionId: string) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.stage === 'SETUP' || a.stage === 'COMPLETED') throw conflict('NOT_LIVE', 'The auction is not running');
      if (a.currentLot) throw conflict('LOT_OPEN', `Finish ${lotName(a.currentLot)} first`);

      let leftover = 0;
      if (a.stage === 'ELITE' || a.stage === 'NORMAL') {
        leftover = (await tx.player.updateMany({ where: poolWhere(auctionId, a.stage, a.mode)!, data: { status: 'UNSOLD' } })).count;
      }
      let to = nextStage(a.stage, false);
      if (a.stage === 'NORMAL' && a.unsoldSecondRound && (await tx.player.count({ where: poolWhere(auctionId, 'UNSOLD_ROUND')! })) > 0) {
        to = 'UNSOLD_ROUND';
      }
      await tx.auction.update({
        where: { id: auctionId },
        data: { stage: to, timerEndsAt: null, pausedRemainingMs: null, ...(to === 'COMPLETED' ? { completedAt: new Date() } : {}) },
      });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'auction.stage',
        entityType: 'auction',
        entityId: auctionId,
        metadata: { from: a.stage, to, markedUnsold: leftover },
      });
    });
  }

  /** Reverses a sale: refunds the team and returns the player to the auction. Allowed at any time. */
  async undoSale(actor: AuthUser, auctionId: string, playerId: string, dto: UndoSaleDto) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      const player = await tx.player.findFirst({ where: { id: playerId, auctionId } });
      if (!player) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Player not found' });
      if (player.status !== 'SOLD' || !player.soldToOwnerId || player.soldPrice === null) throw conflict('NOT_SOLD', `${player.name} is not sold`);

      const owner = await tx.owner.findUniqueOrThrow({ where: { id: player.soldToOwnerId } });
      const balance = owner.balance + player.soldPrice;
      const lot = await tx.lot.findFirst({ where: { OR: [{ playerId }, { secondPlayerId: playerId }], result: { in: ['SOLD', 'UNDONE'] } }, orderBy: { closedAt: 'desc' } });
      await tx.owner.update({ where: { id: owner.id }, data: { balance } });
      await tx.purseTransaction.create({
        data: {
          auctionId,
          ownerId: owner.id,
          type: 'REFUND',
          amount: player.soldPrice,
          balanceAfter: balance,
          playerId,
          lotId: lot?.id ?? null,
          reason: `Sale undone: ${dto.reason}`,
          createdById: actor.id,
        },
      });
      if (lot?.result === 'SOLD') await tx.lot.update({ where: { id: lot.id }, data: { result: 'UNDONE' } });
      // The player leaves the team, so any doubles pair they were in is broken up.
      const pairsRemoved = (await tx.pairEntry.deleteMany({ where: { members: { some: { playerId } } } })).count;
      // Back into the current round if it is the player's own round; otherwise into the unsold pool.
      // Owners-choose has one main round (NORMAL) for every category.
      const ownRound =
        (a.stage === 'NORMAL' && (a.mode === 'OWNERS_CHOOSE' || player.category === 'NORMAL')) || (a.stage === 'ELITE' && player.category === 'ELITE');
      await tx.player.update({
        where: { id: playerId },
        data: { status: ownRound ? 'AVAILABLE' : 'UNSOLD', soldToOwnerId: null, soldPrice: null, soldAt: null },
      });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'player.undo_sale',
        entityType: 'player',
        entityId: playerId,
        metadata: { name: player.name, ownerId: owner.id, teamName: owner.teamName, price: player.soldPrice, reason: dto.reason, balanceAfter: balance, pairsRemoved },
      });
    });
  }

  async adjustPurse(actor: AuthUser, auctionId: string, dto: AdjustPurseDto) {
    return this.mutate(actor, auctionId, async (tx, a) => {
      if (a.stage === 'SETUP') throw conflict('NOT_STARTED', 'Change the purse in the owner settings until the auction starts');
      const owner = await tx.owner.findFirst({ where: { id: dto.ownerId, auctionId } });
      if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Team not found in this auction' });
      const balance = owner.balance + dto.amount;
      if (balance < 0) throw conflict('PURSE_NEGATIVE', `${owner.teamName} has only ${owner.balance} left`);
      await tx.owner.update({ where: { id: owner.id }, data: { balance } });
      await tx.purseTransaction.create({
        data: { auctionId, ownerId: owner.id, type: 'ADJUSTMENT', amount: dto.amount, balanceAfter: balance, reason: dto.reason, createdById: actor.id },
      });
      await this.audit.log(tx, {
        auctionId,
        actorId: actor.id,
        action: 'purse.adjust',
        entityType: 'owner',
        entityId: owner.id,
        metadata: { teamName: owner.teamName, amount: dto.amount, reason: dto.reason, balanceAfter: balance },
      });
    });
  }

  /** Purse ledger. Owners get only their own team; RLS enforces the same in the database. */
  async ledger(viewer: AuthUser, auctionId: string, ownerId?: string) {
    return this.prisma.withUser(viewer, async (tx) => {
      let filterOwner = ownerId;
      if (!isStaff(viewer)) {
        const own = await tx.owner.findUnique({ where: { auctionId_userId: { auctionId, userId: viewer.id } } });
        if (!own) throw new ForbiddenException({ code: 'NOT_PARTICIPANT', message: 'You are not part of this auction' });
        if (ownerId && ownerId !== own.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only see your own purse' });
        filterOwner = own.id;
      }
      return tx.purseTransaction.findMany({
        where: { auctionId, ...(filterOwner ? { ownerId: filterOwner } : {}) },
        orderBy: { createdAt: 'asc' },
        take: 1000,
        include: { owner: { select: { id: true, teamName: true } }, player: { select: { id: true, number: true, name: true } } },
      });
    });
  }

  private async closeLot(tx: Tx, auctionId: string) {
    await tx.auction.update({ where: { id: auctionId }, data: { currentLotId: null, timerEndsAt: null, pausedRemainingMs: null } });
  }

  private async mutate(actor: AuthUser, auctionId: string, fn: (tx: Tx, auction: LockedAuction) => Promise<void>) {
    await this.prisma.withUser(actor, async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;
      if (!locked.length) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
      const auction = await tx.auction.findUniqueOrThrow({ where: { id: auctionId }, include: { currentLot: { include: { player: true, secondPlayer: true } } } });
      await fn(tx, auction);
      await tx.auction.update({ where: { id: auctionId }, data: { liveVersion: { increment: 1 } } });
    });
    await this.gateway.broadcast(auctionId);
  }
}
