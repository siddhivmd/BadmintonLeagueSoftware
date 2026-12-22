import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

type Team = { ownerId: string; balance: number; players: number; pairs: number };

/** 2 owners take turns; 6 players (2 Elite, 4 Normal), squads of 3, one pair per team. */
const RULES = {
  roomBidding: false,
  mode: 'OWNERS_CHOOSE',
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

describe('Owners choose (turns and pair lots)', () => {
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

  it('runs turns, random picks, a pair sale, unsold pair and undo', async () => {
    const res = await api(app, admin).post('/auctions').send({ name: 'Demo Owners Choose', ...RULES }).expect(201);
    const auctionId = res.body.data.id as string;
    expect(res.body.data.mode).toBe('OWNERS_CHOOSE');
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV }).expect(201);
    const a = await addOwner(app, admin, auctionId, 'Demo Smashers');
    const b = await addOwner(app, admin, auctionId, 'Demo Rally Kings');
    const A = a.owner.id;
    const B = b.owner.id;
    const players = await prisma.player.findMany({ where: { auctionId } });
    const id = (name: string) => players.find((p) => p.name === name)!.id;

    const act = (user: TestUser, action: string, body: object = {}) => api(app, user).post(`/auctions/${auctionId}/live/${action}`).send(body);
    const team = (snap: { teams: Team[] }, ownerId: string) => snap.teams.find((t) => t.ownerId === ownerId)!;

    let snap = (await act(auctioneer, 'start').expect(200)).body.data;
    expect(snap).toMatchObject({ stage: 'NORMAL', mode: 'OWNERS_CHOOSE', turn: { ownerId: A }, availableByCategory: { elite: 2, normal: 4 } });
    await api(app, admin).patch(`/auctions/${auctionId}`).send({ mode: 'CLASSIC' }).expect(409);
    expect((await act(auctioneer, 'next').expect(409)).body.error.code).toBe('OWNERS_CHOOSE');

    // Only the owner whose turn it is (or staff) chooses.
    expect((await act(b.user, 'choose', { pick: 'NORMAL' }).expect(403)).body.error.code).toBe('NOT_YOUR_TURN');
    await act(a.user, 'choose', { pick: 'NORMAL', playerIds: [id('Demo Normal A1'), id('Demo Normal B1')] }).expect(400);
    snap = (await act(a.user, 'choose', { pick: 'ELITE' }).expect(200)).body.data;
    expect(snap.lot).toMatchObject({ pick: 'ELITE', pickedByTeamName: 'Demo Smashers', secondPlayer: null, basePrice: 5000 });
    expect(snap.lot.player.category).toBe('ELITE');
    expect(snap.turn).toBeNull();
    await act(b.user, 'choose', { pick: 'NORMAL' }).expect(409);
    await act(a.user, 'bid', { amount: 5000 }).expect(200);
    snap = (await act(auctioneer, 'sell').expect(200)).body.data;
    expect(snap.turn.ownerId).toBe(B);

    // B asks for a pair: base price is the sum, the winner gets both as a doubles pair.
    snap = (await act(b.user, 'choose', { pick: 'PAIR', playerIds: [id('Demo Normal A1'), id('Demo Normal B1')] }).expect(200)).body.data;
    expect(snap.lot).toMatchObject({ pick: 'PAIR', basePrice: 2000, nextBid: 2000 });
    expect([snap.lot.player.name, snap.lot.secondPlayer.name]).toEqual(['Demo Normal A1', 'Demo Normal B1']);
    // A already has an Elite and must still fit the exact Batch A count, so only B bids here.
    await act(b.user, 'bid', { amount: 2000 }).expect(200);
    snap = (await act(auctioneer, 'sell').expect(200)).body.data;
    expect(snap.lastResult).toMatchObject({ result: 'SOLD', price: 2000, teamName: 'Demo Rally Kings' });
    expect(snap.lastResult.secondPlayer.name).toBe('Demo Normal B1');
    expect(team(snap, B)).toMatchObject({ balance: 18000, players: 2, pairs: 1 });
    const ledger = (await api(app, auctioneer).get(`/auctions/${auctionId}/purse/ledger?ownerId=${B}`).expect(200)).body.data as { type: string; amount: number; balanceAfter: number }[];
    expect(ledger.filter((l) => l.type === 'PURCHASE').map((l) => [l.amount, l.balanceAfter])).toEqual([[-1000, 19000], [-1000, 18000]]);
    const pair = await prisma.pairEntry.findFirst({ where: { ownerId: B }, include: { members: true } });
    expect(pair!.members.map((m) => m.playerId).sort()).toEqual([id('Demo Normal A1'), id('Demo Normal B1')].sort());

    // A already has an Elite; staff can choose on A's behalf.
    expect(snap.turn.ownerId).toBe(A);
    expect((await act(auctioneer, 'choose', { pick: 'ELITE' }).expect(409)).body.error.code).toBe('ELITE_LIMIT');
    snap = (await act(auctioneer, 'choose', { pick: 'NORMAL' }).expect(200)).body.data;
    expect(snap.lot.player.category).toBe('NORMAL');
    await act(auctioneer, 'cancel').expect(200);

    // B cannot take a second pair.
    await act(b.user, 'choose', { pick: 'PAIR', playerIds: [id('Demo Elite Two'), players.find((p) => p.status === 'AVAILABLE' && p.category === 'NORMAL' && ![id('Demo Normal A1'), id('Demo Normal B1')].includes(p.id))!.id] }).expect(409);

    // Undo one half of the pair: refund that player's share, the pair is broken up, player back in the pool.
    await api(app, auctioneer).post(`/auctions/${auctionId}/players/${id('Demo Normal A1')}/undo-sale`).send({ reason: 'Demo correction' }).expect(200);
    snap = (await api(app, auctioneer).get(`/auctions/${auctionId}/live`).expect(200)).body.data;
    expect(team(snap, B)).toMatchObject({ balance: 19000, players: 1, pairs: 0 });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: id('Demo Normal A1') } })).status).toBe('AVAILABLE');

    // An unsold pair lot marks both players unsold.
    const free = [{ id: id('Demo Normal A1') }, { id: id('Demo Normal B2') }];
    snap = (await act(b.user, 'choose', { pick: 'PAIR', playerIds: [free[0].id, free[1].id] }).expect(200)).body.data;
    await act(auctioneer, 'unsold').expect(200);
    const after = await prisma.player.findMany({ where: { id: { in: [free[0].id, free[1].id] } } });
    expect(after.map((p) => p.status)).toEqual(['UNSOLD', 'UNSOLD']);
  });

  it('skips full squads when passing the turn', async () => {
    const res = await api(app, admin).post('/auctions').send({ name: 'Demo Turn Skip', ...RULES, maxPlayersPerOwner: 1, batchAPerOwner: 0, expectedBatchA: 0, expectedBatchB: 6 }).expect(201);
    const auctionId = res.body.data.id as string;
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV.replace(/,A$/gm, ',B') }).expect(201);
    const a = await addOwner(app, admin, auctionId, 'Demo Smashers');
    const b = await addOwner(app, admin, auctionId, 'Demo Rally Kings');
    const act = (user: TestUser, action: string, body: object = {}) => api(app, user).post(`/auctions/${auctionId}/live/${action}`).send(body);

    await act(admin, 'start', { overrideErrors: true }).expect(200);
    await act(a.user, 'choose', { pick: 'NORMAL' }).expect(200);
    await act(a.user, 'bid', { amount: 1000 }).expect(200);
    let snap = (await act(auctioneer, 'sell').expect(200)).body.data;
    expect(snap.turn.ownerId).toBe(b.owner.id);
    await act(b.user, 'choose', { pick: 'NORMAL' }).expect(200);
    await act(auctioneer, 'unsold').expect(200);
    // A's squad is full, so the turn stays with B.
    snap = (await api(app, b.user).get(`/auctions/${auctionId}/live`).expect(200)).body.data;
    expect(snap.turn.ownerId).toBe(b.owner.id);
  });
});
