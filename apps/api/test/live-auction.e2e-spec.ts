import type { NestExpressApplication } from '@nestjs/platform-express';
import { io, type Socket } from 'socket.io-client';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

type Team = { ownerId: string; balance: number; players: number; maxBid: number; blocker: { code: string } | null };

/** Small auction: 2 owners, 6 players (2 Elite, 4 Normal; 3 Batch A, 3 Batch B), squads of 3. */
const RULES = {
  expectedOwners: 2,
  expectedPlayers: 6,
  expectedElite: 2,
  expectedNormal: 4,
  expectedBatchA: 3,
  expectedBatchB: 3,
  maxPlayersPerOwner: 3,
  batchAPerOwner: 1,
  maxElitePerOwner: 1,
  maxPairsPerOwner: 1,
  defaultPurse: 20000,
  eliteBasePrice: 5000,
  normalBasePrice: 1000,
  roomBidding: false,
};
const CSV = [
  'name,category,batch',
  'Demo Elite One,ELITE,A',
  'Demo Elite Two,ELITE,B',
  'Demo Normal A1,NORMAL,A',
  'Demo Normal A2,NORMAL,A',
  'Demo Normal B1,NORMAL,B',
  'Demo Normal B2,NORMAL,B',
].join('\n');

describe('Live auction', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let auctioneer: TestUser;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
    auctioneer = await createUser(app, 'AUCTIONEER');
  });
  afterAll(async () => app.close());

  async function setupAuction(rules: Record<string, unknown> = RULES) {
    const res = await api(app, admin).post('/auctions').send({ name: 'Demo Live Auction', ...rules }).expect(201);
    const auctionId = res.body.data.id as string;
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV }).expect(201);
    const a = await addOwner(app, admin, auctionId, 'Demo Smashers');
    const b = await addOwner(app, admin, auctionId, 'Demo Rally Kings');
    return { auctionId, a, b };
  }

  const live = (user: TestUser, auctionId: string) => ({
    get: () => api(app, user).get(`/auctions/${auctionId}/live`),
    act: (action: string, body: object = {}) => api(app, user).post(`/auctions/${auctionId}/live/${action}`).send(body),
  });
  const team = (snap: { teams: Team[] }, ownerId: string) => snap.teams.find((t) => t.ownerId === ownerId)!;

  it('blocks starting with readiness errors unless an admin overrides', async () => {
    const { auctionId, a } = await setupAuction({ ...RULES, expectedBatchA: 24 });
    await live(a.user, auctionId).act('start').expect(403);
    const res = await live(auctioneer, auctionId).act('start').expect(409);
    expect(res.body.error.code).toBe('NOT_READY');
    expect(res.body.error.details[0].key).toBe('config.batches');
    await live(auctioneer, auctionId).act('start', { overrideErrors: true }).expect(409);
    const started = await live(admin, auctionId).act('start', { overrideErrors: true }).expect(200);
    expect(started.body.data.stage).toBe('ELITE');
    const audit = await prisma.auditLog.findFirst({ where: { auctionId, action: 'auction.start' } });
    expect((audit!.metadata as { overriddenErrors: string[] }).overriddenErrors).toHaveLength(2);
  });

  it('room bidding: only staff enter bids, and there is no clock', async () => {
    const { auctionId, a, b } = await setupAuction({ ...RULES, roomBidding: true });
    const staff = live(auctioneer, auctionId);
    await staff.act('start').expect(200);
    let snap = (await staff.act('next').expect(200)).body.data;
    expect(snap).toMatchObject({ roomBidding: true, timerEndsAt: null, paused: false });
    expect((await live(a.user, auctionId).act('bid', { amount: 5000 }).expect(403)).body.error.code).toBe('ROOM_BIDDING');
    // An expired clock left over in the database does not stop the operator.
    await prisma.auction.update({ where: { id: auctionId }, data: { timerEndsAt: new Date(Date.now() - 1000) } });
    await staff.act('bid', { amount: 5000, ownerId: a.owner.id }).expect(200);
    await prisma.auction.update({ where: { id: auctionId }, data: { timerEndsAt: null, pausedRemainingMs: 8000 } });
    await staff.act('bid', { amount: 8000, jump: true, ownerId: b.owner.id }).expect(200);
    snap = (await staff.act('sell').expect(200)).body.data;
    expect(snap.lastResult).toMatchObject({ result: 'SOLD', price: 8000 });
    expect(team(snap, b.owner.id).balance).toBe(12000);
  });

  it('runs Elite, Normal and unsold rounds with purse ledger and undo', async () => {
    const { auctionId, a, b } = await setupAuction();
    const A = a.owner.id;
    const B = b.owner.id;
    const staff = live(auctioneer, auctionId);
    const ownerA = live(a.user, auctionId);
    const ownerB = live(b.user, auctionId);

    // Start: opening balances recorded in the ledger.
    await ownerA.act('bid', { amount: 5000 }).expect(409);
    let snap = (await staff.act('start').expect(200)).body.data;
    expect(snap.stage).toBe('ELITE');
    expect(team(snap, A).balance).toBe(20000);
    await api(app, admin).patch(`/auctions/${auctionId}`).send({ countdownSeconds: 20 }).expect(409);

    // Elite round goes in number order.
    snap = (await staff.act('next').expect(200)).body.data;
    expect(snap.lot.player.name).toBe('Demo Elite One');
    expect(snap.lot.nextBid).toBe(5000);
    expect(snap.lot.player.mobile).toBeUndefined();
    await staff.act('next').expect(409);

    await ownerA.act('bid', { amount: 5000 }).expect(200);
    expect((await ownerA.act('bid', { amount: 5500 }).expect(409)).body.error.code).toBe('ALREADY_LEADING');
    const outdated = await ownerB.act('bid', { amount: 5000 }).expect(409);
    expect(outdated.body.error).toMatchObject({ code: 'BID_OUTDATED', details: { nextBid: 5500 } });
    await ownerB.act('bid', { amount: 5500, ownerId: A }).expect(403);
    snap = (await ownerB.act('bid', { amount: 5500 }).expect(200)).body.data;
    expect(snap.lot).toMatchObject({ currentBid: 5500, leaderOwnerId: B, nextBid: 6000 });
    expect(snap.lot.bids.map((x: { amount: number }) => x.amount)).toEqual([5500, 5000]);

    // Jump bids and undoing a bid are for staff only; undo gives the lead back.
    await ownerA.act('bid', { amount: 9000, jump: true }).expect(409);
    snap = (await staff.act('bid', { amount: 9000, jump: true, ownerId: A }).expect(200)).body.data;
    expect(snap.lot).toMatchObject({ currentBid: 9000, leaderOwnerId: A });
    await ownerB.act('undo-bid').expect(403);
    snap = (await staff.act('undo-bid').expect(200)).body.data;
    expect(snap.lot).toMatchObject({ currentBid: 5500, leaderOwnerId: B, nextBid: 6000 });

    // Only staff confirm the sale.
    await ownerB.act('sell').expect(403);
    snap = (await staff.act('sell').expect(200)).body.data;
    expect(snap.lot).toBeNull();
    expect(snap.lastResult).toMatchObject({ result: 'SOLD', price: 5500 });
    expect(team(snap, B)).toMatchObject({ balance: 14500, players: 1 });

    // Second Elite: B already has one, so B is blocked; nobody bids -> unsold.
    snap = (await staff.act('next').expect(200)).body.data;
    expect(snap.lot.player.name).toBe('Demo Elite Two');
    expect(team(snap, B).blocker?.code).toBe('ELITE_LIMIT');
    expect(team(snap, A).blocker).toBeNull();
    expect((await ownerB.act('bid', { amount: 5000 }).expect(409)).body.error.code).toBe('ELITE_LIMIT');
    await staff.act('sell').expect(409);
    snap = (await staff.act('unsold').expect(200)).body.data;
    expect(snap.counts).toMatchObject({ sold: 1, unsold: 1 });

    // Normal round: random draw; the auctioneer bids on A's behalf.
    expect((await staff.act('next').expect(409)).body.error.code).toBe('POOL_EMPTY');
    snap = (await staff.act('advance').expect(200)).body.data;
    expect(snap.stage).toBe('NORMAL');
    expect(snap.poolRemaining).toBe(4);
    await staff.act('next', { playerId: snap.lot?.player?.id ?? '00000000-0000-4000-8000-000000000000' }).expect(400);
    snap = (await staff.act('next').expect(200)).body.data;
    expect(snap.lot.basePrice).toBe(1000);
    await staff.act('bid', { amount: 1000 }).expect(400);
    await staff.act('bid', { amount: 1000, ownerId: A }).expect(200);
    snap = (await staff.act('sell').expect(200)).body.data;
    expect(team(snap, A)).toMatchObject({ balance: 19000, players: 1 });

    // Purse reserve: A has 19000 and 2 places left, so must keep 1000 -> max bid 18000.
    expect(team(snap, A).maxBid).toBe(18000);

    // Pause blocks bids, timer expiry blocks bids.
    // The draw is random and both teams already hold their one Batch A player, so redraw
    // (cancel keeps the player in the pool) until someone may bid.
    snap = (await staff.act('next').expect(200)).body.data;
    for (let i = 0; i < 30 && team(snap, A).blocker && team(snap, B).blocker; i++) {
      await staff.act('cancel').expect(200);
      snap = (await staff.act('next').expect(200)).body.data;
    }
    const bidder = team(snap, A).blocker ? ownerB : ownerA;
    await staff.act('pause').expect(200);
    expect((await bidder.act('bid', { amount: 1000 }).expect(409)).body.error.code).toBe('PAUSED');
    snap = (await staff.act('resume').expect(200)).body.data;
    expect(snap.paused).toBe(false);
    await prisma.auction.update({ where: { id: auctionId }, data: { timerEndsAt: new Date(Date.now() - 1000) } });
    expect((await bidder.act('bid', { amount: 1000 }).expect(409)).body.error.code).toBe('TIMER_ENDED');
    await staff.act('restart-timer').expect(200);
    await bidder.act('bid', { amount: 1000 }).expect(200);
    await staff.act('cancel').expect(200);

    // Ledger privacy: API and database (RLS) both restrict owners to their own rows.
    await api(app, a.user).get(`/auctions/${auctionId}/purse/ledger?ownerId=${B}`).expect(403);
    const mine = (await api(app, a.user).get(`/auctions/${auctionId}/purse/ledger`).expect(200)).body.data;
    expect(mine.map((t: { type: string }) => t.type)).toEqual(['OPENING', 'PURCHASE']);
    expect(mine.every((t: { ownerId: string }) => t.ownerId === A)).toBe(true);
    const all = (await api(app, auctioneer).get(`/auctions/${auctionId}/purse/ledger`).expect(200)).body.data;
    expect(all).toHaveLength(4);

    const rlsVisible = await prisma.withUser({ id: a.user.id, role: 'OWNER' }, (tx) => tx.purseTransaction.count({ where: { auctionId } }));
    expect(rlsVisible).toBe(2);
    await expect(
      prisma.withUser({ id: a.user.id, role: 'OWNER' }, (tx) =>
        tx.purseTransaction.create({ data: { auctionId, ownerId: A, type: 'ADJUSTMENT', amount: 1, balanceAfter: 1 } }),
      ),
    ).rejects.toThrow();
    await expect(prisma.$executeRaw`UPDATE purse_transactions SET amount = 0 WHERE auction_id = ${auctionId}::uuid`).rejects.toThrow();

    // Purse adjustment: admin only, never below zero.
    await api(app, auctioneer).post(`/auctions/${auctionId}/purse/adjust`).send({ ownerId: A, amount: 500, reason: 'Demo bonus' }).expect(403);
    await api(app, admin).post(`/auctions/${auctionId}/purse/adjust`).send({ ownerId: A, amount: -999999, reason: 'Too much' }).expect(409);
    snap = (await api(app, admin).post(`/auctions/${auctionId}/purse/adjust`).send({ ownerId: A, amount: 500, reason: 'Demo bonus' }).expect(200)).body.data;
    expect(team(snap, A).balance).toBe(19500);

    // Undo the Elite sale: refunded, and the player goes to the unsold pool (Elite round is over).
    const elite = await prisma.player.findFirstOrThrow({ where: { auctionId, name: 'Demo Elite One' } });
    await api(app, b.user).post(`/auctions/${auctionId}/players/${elite.id}/undo-sale`).send({ reason: 'Wrong team' }).expect(403);
    snap = (await api(app, auctioneer).post(`/auctions/${auctionId}/players/${elite.id}/undo-sale`).send({ reason: 'Wrong team' }).expect(200)).body.data;
    expect(team(snap, B)).toMatchObject({ balance: 20000, players: 0 });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: elite.id } })).status).toBe('UNSOLD');
    await api(app, auctioneer).post(`/auctions/${auctionId}/players/${elite.id}/undo-sale`).send({ reason: 'Again' }).expect(409);
    const bLedger = await prisma.withUser({ id: auctioneer.id, role: 'AUCTIONEER' }, (tx) =>
      tx.purseTransaction.findMany({ where: { ownerId: B }, orderBy: { createdAt: 'asc' } }),
    );
    expect(bLedger.map((t) => [t.type, t.amount, t.balanceAfter])).toEqual([
      ['OPENING', 20000, 20000],
      ['PURCHASE', -5500, 14500],
      ['REFUND', 5500, 20000],
    ]);

    // Closing the Normal round marks the 3 waiting players unsold; unsold round has 5.
    snap = (await staff.act('advance').expect(200)).body.data;
    expect(snap.stage).toBe('UNSOLD_ROUND');
    expect(snap.poolRemaining).toBe(5);
    snap = (await staff.act('next').expect(200)).body.data;
    await staff.act('unsold').expect(200);
    snap = (await staff.get().expect(200)).body.data;
    expect(snap.poolRemaining).toBe(4);

    snap = (await staff.act('advance').expect(200)).body.data;
    expect(snap.stage).toBe('COMPLETED');
    expect((await staff.act('next').expect(409)).body.error.code).toBe('NOT_LIVE');

    // Every live change is audited.
    const actions = (await prisma.auditLog.findMany({ where: { auctionId }, select: { action: true } })).map((x) => x.action);
    for (const act of ['auction.start', 'lot.open', 'lot.bid', 'lot.sell', 'lot.unsold', 'lot.cancel', 'auction.stage', 'player.undo_sale', 'purse.adjust']) {
      expect(actions).toContain(act);
    }
  });

  it('keeps other auctions private and pushes live updates over the socket', async () => {
    const { auctionId, a, b } = await setupAuction();
    const other = await setupAuction();
    await api(app, a.user).get(`/auctions/${other.auctionId}/live`).expect(403);
    await api(app, a.user).post(`/auctions/${other.auctionId}/live/bid`).send({ amount: 5000 }).expect(403);
    await api(app, a.user).get(`/auctions/${other.auctionId}/purse/ledger`).expect(403);

    await app.listen(0);
    const port = (app.getHttpServer().address() as { port: number }).port;
    const connect = (token: string) => io(`http://127.0.0.1:${port}/live`, { auth: { token }, transports: ['websocket'], forceNew: true });
    const sockets: Socket[] = [];
    try {
      const bad = connect('not-a-token');
      sockets.push(bad);
      expect((await new Promise<Error>((resolve) => bad.on('connect_error', resolve))).message).toBe('UNAUTHENTICATED');

      const sock = connect(a.user.token);
      sockets.push(sock);
      const denied = await sock.emitWithAck('join', { auctionId: other.auctionId });
      expect(denied).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
      const joined = await sock.emitWithAck('join', { auctionId });
      expect(joined).toMatchObject({ ok: true, data: { auctionId, stage: 'SETUP' } });

      const pushed = new Promise<{ stage: string; version: number }>((resolve) => sock.once('state', resolve));
      await live(auctioneer, auctionId).act('start').expect(200);
      expect(await pushed).toMatchObject({ stage: 'ELITE', version: 1 });

      // Two owners bid the same amount at the same moment: exactly one wins.
      await live(auctioneer, auctionId).act('next').expect(200);
      const results = await Promise.all([live(a.user, auctionId).act('bid', { amount: 5000 }), live(b.user, auctionId).act('bid', { amount: 5000 })]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 409]);
      const lot = (await live(auctioneer, auctionId).get().expect(200)).body.data.lot;
      expect(lot.bids).toHaveLength(1);
    } finally {
      for (const s of sockets) s.disconnect();
    }
  });
});
