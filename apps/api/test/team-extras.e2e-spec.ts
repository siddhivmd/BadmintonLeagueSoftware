import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

const RULES = {
  roomBidding: false,
  expectedOwners: 2,
  expectedPlayers: 8,
  expectedElite: 2,
  expectedNormal: 6,
  expectedBatchA: 4,
  expectedBatchB: 4,
  maxPlayersPerOwner: 4,
  batchAPerOwner: 2,
  maxElitePerOwner: 1,
  maxPairsPerOwner: 1,
  autoPairing: true,
  registrationFee: 5000,
};
const CSV = ['name,category,batch', 'P1,ELITE,A', 'P2,ELITE,B', 'P3,NORMAL,A', 'P4,NORMAL,A', 'P5,NORMAL,B', 'P6,NORMAL,B', 'P7,NORMAL,A', 'P8,NORMAL,B'].join('\n');

describe('Pairs, registration payments, T-shirts and prizes', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let auctioneer: TestUser;
  let auctionId: string;
  let a: Awaited<ReturnType<typeof addOwner>>;
  let b: Awaited<ReturnType<typeof addOwner>>;
  const p: Record<string, string> = {};

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
    auctioneer = await createUser(app, 'AUCTIONEER');
    auctionId = (await api(app, admin).post('/auctions').send({ name: 'Demo Extras Auction', ...RULES }).expect(201)).body.data.id;
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV }).expect(201);
    a = await addOwner(app, admin, auctionId, 'Demo Extras A');
    b = await addOwner(app, admin, auctionId, 'Demo Extras B');
    for (const pl of await prisma.player.findMany({ where: { auctionId } })) p[pl.name] = pl.id;
  });
  afterAll(async () => app.close());

  it('auctioneers can add and edit owners during setup, but only admins remove them', async () => {
    const id = (await api(app, admin).post('/auctions').send({ name: 'Demo Auctioneer Owners' }).expect(201)).body.data.id;
    const created = await api(app, auctioneer)
      .post(`/auctions/${id}/owners`)
      .send({ name: 'Demo Owner Zed', email: `zed.${Date.now()}@demo.test`, teamName: 'Demo Zed Team' })
      .expect(201);
    expect(created.body.data.setupUrl).toContain('/reset-password?token=');
    const ownerId = created.body.data.owner.id;
    await api(app, auctioneer).patch(`/auctions/${id}/owners/${ownerId}`).send({ teamName: 'Demo Zed Smashers' }).expect(200);
    await api(app, auctioneer).post(`/auctions/${id}/owners/${ownerId}/setup-link`).expect(201);
    await api(app, auctioneer).delete(`/auctions/${id}/owners/${ownerId}`).expect(403);
    // Existing owner logins can be picked to join another auction.
    const accounts = (await api(app, auctioneer).get('/users/owner-accounts').expect(200)).body.data as { email: string }[];
    expect(accounts.length).toBeGreaterThan(0);
    await api(app, a.user).get('/users/owner-accounts').expect(403);
  });

  /** Fixture shortcut: record purchases directly (the bidding itself is covered in live-auction tests). */
  async function sell(name: string, ownerId: string, price: number) {
    await prisma.player.update({ where: { id: p[name] }, data: { status: 'SOLD', soldToOwnerId: ownerId, soldPrice: price, soldAt: new Date() } });
    await prisma.owner.update({ where: { id: ownerId }, data: { balance: { decrement: price } } });
  }

  describe('doubles pairs', () => {
    it('only pairs two of a team’s own players, one pair each, within the limit', async () => {
      const pairs = (u: TestUser) => api(app, u).post(`/auctions/${auctionId}/pairs`);
      expect((await pairs(a.user).send({ playerIds: [p.P1, p.P3] }).expect(409)).body.error.code).toBe('NOT_STARTED');

      await api(app, auctioneer).post(`/auctions/${auctionId}/live/start`).expect(200);
      await sell('P1', a.owner.id, 9000);
      await sell('P3', a.owner.id, 3000);
      await sell('P4', a.owner.id, 2000);
      await sell('P5', a.owner.id, 1000);
      await sell('P2', b.owner.id, 8000);
      await sell('P6', b.owner.id, 1000);

      const created = await pairs(a.user).send({ playerIds: [p.P1, p.P3], name: 'Demo Smash Bros' }).expect(201);
      expect(created.body.data.players.map((x: { name: string }) => x.name).sort()).toEqual(['P1', 'P3']);
      expect(created.body.data.players[0].mobile).toBeUndefined();

      expect((await pairs(a.user).send({ playerIds: [p.P1, p.P4] }).expect(409)).body.error.code).toBe('ALREADY_PAIRED');
      expect((await pairs(a.user).send({ playerIds: [p.P4, p.P5] }).expect(409)).body.error.code).toBe('PAIR_LIMIT');
      expect((await pairs(a.user).send({ playerIds: [p.P2, p.P6] }).expect(409)).body.error.code).toBe('NOT_IN_SQUAD');
      await pairs(a.user).send({ playerIds: [p.P4, p.P4] }).expect(400);
      await pairs(a.user).send({ playerIds: [p.P4] }).expect(400);
      await pairs(a.user).send({ playerIds: [p.P2, p.P6], ownerId: b.owner.id }).expect(403);

      // Staff must name the team.
      await pairs(auctioneer).send({ playerIds: [p.P2, p.P6] }).expect(400);
      const bPair = await pairs(auctioneer).send({ playerIds: [p.P2, p.P6], ownerId: b.owner.id }).expect(201);

      // Everyone in the auction sees the pairs; owners remove only their own.
      const list = await api(app, b.user).get(`/auctions/${auctionId}/pairs`).expect(200);
      expect(list.body.data).toHaveLength(2);
      await api(app, a.user).delete(`/auctions/${auctionId}/pairs/${bPair.body.data.id}`).expect(403);
      await api(app, b.user).delete(`/auctions/${auctionId}/pairs/${bPair.body.data.id}`).expect(200);
    });

    it('lets only one of two simultaneous requests take the last pair place', async () => {
      await prisma.pairEntry.deleteMany({ where: { ownerId: a.owner.id } });
      const results = await Promise.all([
        api(app, a.user).post(`/auctions/${auctionId}/pairs`).send({ playerIds: [p.P1, p.P3] }),
        api(app, a.user).post(`/auctions/${auctionId}/pairs`).send({ playerIds: [p.P4, p.P5] }),
      ]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409]);
      expect(await prisma.pairEntry.count({ where: { ownerId: a.owner.id } })).toBe(1);
    });

    it('auto-pairs the highest-priced unpaired players and breaks a pair when a sale is undone', async () => {
      await prisma.pairEntry.deleteMany({ where: { ownerId: a.owner.id } });
      const res = await api(app, a.user).post(`/auctions/${auctionId}/pairs/auto`).send({}).expect(201);
      expect(res.body.data.created).toBe(1);
      const [pair] = (await api(app, a.user).get(`/auctions/${auctionId}/pairs?ownerId=${a.owner.id}`).expect(200)).body.data;
      expect(pair.players.map((x: { name: string }) => x.name)).toEqual(['P1', 'P3']);

      await api(app, auctioneer).post(`/auctions/${auctionId}/players/${p.P3}/undo-sale`).send({ reason: 'Demo correction' }).expect(200);
      expect(await prisma.pairEntry.count({ where: { ownerId: a.owner.id } })).toBe(0);
      const audit = await prisma.auditLog.findFirst({ where: { auctionId, action: 'player.undo_sale' } });
      expect((audit!.metadata as { pairsRemoved: number }).pairsRemoved).toBe(1);
    });
  });

  describe('registration payments', () => {
    const reg = (u: TestUser) => api(app, u).get(`/auctions/${auctionId}/registration`);
    const pay = (u: TestUser, body: object) => api(app, u).post(`/auctions/${auctionId}/registration/payments`).send(body);

    it('records payments by hand, reports what is due and voids mistakes', async () => {
      await pay(a.user, { ownerId: a.owner.id, amount: 5000, method: 'UPI' }).expect(403);
      await pay(auctioneer, { ownerId: a.owner.id, amount: 5000, method: 'UPI' }).expect(403);
      const card = await pay(admin, { ownerId: a.owner.id, amount: 2000, method: 'OTHER', reference: '4111 1111 1111 1111' }).expect(400);
      expect(card.body.error.code).toBe('CARD_NUMBER');
      await pay(admin, { ownerId: a.owner.id, amount: 0, method: 'CASH' }).expect(400);
      await pay(admin, { ownerId: a.owner.id, amount: 100, method: 'CARD' }).expect(400);

      const first = await pay(admin, { ownerId: a.owner.id, amount: 2000, method: 'UPI', reference: 'UPI-412345678901' }).expect(201);
      let teamA = (await reg(admin).expect(200)).body.data.teams.find((t: { ownerId: string }) => t.ownerId === a.owner.id);
      expect(teamA).toMatchObject({ fee: 5000, paid: 2000, due: 3000, status: 'PARTIAL' });

      await pay(admin, { ownerId: a.owner.id, amount: 3000, method: 'CASH', reference: 'RCPT 0042' }).expect(201);
      await pay(admin, { ownerId: a.owner.id, amount: 1000, method: 'CASH' }).expect(201);
      teamA = (await reg(admin).expect(200)).body.data.teams.find((t: { ownerId: string }) => t.ownerId === a.owner.id);
      expect(teamA.status).toBe('OVERPAID');

      const voidUrl = `/auctions/${auctionId}/registration/payments/${first.body.data.id}/void`;
      await api(app, admin).post(voidUrl).send({}).expect(400);
      await api(app, auctioneer).post(voidUrl).send({ reason: 'Entered twice' }).expect(403);
      await api(app, admin).post(voidUrl).send({ reason: 'Entered twice' }).expect(200);
      expect((await api(app, admin).post(voidUrl).send({ reason: 'Again' }).expect(409)).body.error.code).toBe('ALREADY_VOID');
      const summary = (await reg(admin).expect(200)).body.data;
      teamA = summary.teams.find((t: { ownerId: string }) => t.ownerId === a.owner.id);
      expect(teamA).toMatchObject({ paid: 4000, due: 1000, status: 'PARTIAL' });
      expect(teamA.payments).toHaveLength(3);
      expect(summary.totals).toMatchObject({ expected: 10000, collected: 4000, due: 6000, paidTeams: 0 });
    });

    it('keeps each owner’s payments private, in the API and in the database', async () => {
      const mine = (await reg(b.user).expect(200)).body.data;
      expect(mine.teams).toHaveLength(1);
      expect(mine.teams[0].ownerId).toBe(b.owner.id);
      expect(JSON.stringify(mine)).not.toContain('UPI-412345678901');

      const asB = { id: b.user.id, role: 'OWNER' as const };
      expect(await prisma.withUser(asB, (tx) => tx.registrationPayment.count({ where: { auctionId } }))).toBe(0);
      expect(await prisma.withUser({ id: a.user.id, role: 'OWNER' }, (tx) => tx.registrationPayment.count({ where: { auctionId } }))).toBe(3);
      const row = { auctionId, ownerId: b.owner.id, amount: 1, method: 'CASH' as const, paidAt: new Date() };
      await expect(prisma.withUser(asB, (tx) => tx.registrationPayment.create({ data: row }))).rejects.toThrow();
      await expect(prisma.withUser({ id: auctioneer.id, role: 'AUCTIONEER' }, (tx) => tx.registrationPayment.create({ data: row }))).rejects.toThrow();
      await expect(prisma.withUser({ id: admin.id, role: 'ADMIN' }, (tx) => tx.registrationPayment.deleteMany({ where: { auctionId } }))).rejects.toThrow();
    });
  });

  describe('T-shirt report', () => {
    it('totals sizes for staff and lists owners without a size', async () => {
      await api(app, admin).patch(`/auctions/${auctionId}/owners/${b.owner.id}`).send({ tshirtSize: null }).expect(200);
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/me`).send({ tshirtSize: 'XL', tshirtQty: 3 }).expect(200);
      await api(app, a.user).get(`/auctions/${auctionId}/owners/tshirt-report`).expect(403);
      const res = (await api(app, auctioneer).get(`/auctions/${auctionId}/owners/tshirt-report`).expect(200)).body.data;
      expect(res.bySize).toEqual([{ size: 'XL', quantity: 3, owners: 1 }]);
      expect(res.totalQuantity).toBe(3);
      expect(res.missing).toEqual([expect.objectContaining({ ownerId: b.owner.id })]);
    });
  });

  describe('prizes', () => {
    it('are managed by admins, visible to everyone and awarded to teams', async () => {
      const url = `/auctions/${auctionId}/prizes`;
      await api(app, a.user).post(url).send({ title: 'Winner' }).expect(403);
      await api(app, auctioneer).post(url).send({ title: 'Winner' }).expect(403);
      await api(app, admin).post(url).send({ title: 'W' }).expect(400);
      await api(app, admin).post(url).send({ title: 'Winner', amount: -1 }).expect(400);
      const winner = (await api(app, admin).post(url).send({ title: 'Winner', amount: 25000, description: 'Demo trophy and cash' }).expect(201)).body.data;
      const runner = (await api(app, admin).post(url).send({ title: 'Runner-up', amount: 10000 }).expect(201)).body.data;
      expect([winner.position, runner.position]).toEqual([1, 2]);

      await api(app, admin).post(`${url}/${winner.id}/award`).send({ ownerId: '00000000-0000-4000-8000-000000000000' }).expect(404);
      await api(app, a.user).post(`${url}/${winner.id}/award`).send({ ownerId: a.owner.id }).expect(403);
      const awarded = (await api(app, admin).post(`${url}/${winner.id}/award`).send({ ownerId: a.owner.id }).expect(200)).body.data;
      expect(awarded.owner).toMatchObject({ id: a.owner.id, teamName: 'Demo Extras A' });
      expect(awarded.awardedAt).toBeTruthy();

      const seen = (await api(app, b.user).get(url).expect(200)).body.data;
      expect(seen.map((x: { title: string }) => x.title)).toEqual(['Winner', 'Runner-up']);

      expect((await api(app, admin).post(`${url}/${winner.id}/award`).send({ ownerId: null }).expect(200)).body.data.owner).toBeNull();
      expect((await api(app, admin).patch(`${url}/${runner.id}`).send({ amount: 12000 }).expect(200)).body.data.amount).toBe(12000);
      await api(app, admin).delete(`${url}/${runner.id}`).expect(200);
      expect((await api(app, admin).get(url).expect(200)).body.data).toHaveLength(1);

      const actions = (await prisma.auditLog.findMany({ where: { auctionId }, select: { action: true } })).map((x) => x.action);
      for (const act of ['pair.create', 'pair.remove', 'pair.auto', 'payment.record', 'payment.void', 'prize.create', 'prize.award', 'prize.unaward', 'prize.update', 'prize.remove']) {
        expect(actions).toContain(act);
      }
    });
  });
});
