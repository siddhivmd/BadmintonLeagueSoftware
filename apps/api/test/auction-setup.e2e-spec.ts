import type { NestExpressApplication } from '@nestjs/platform-express';
import { addOwner, api, createTestApp, createUser, playersCsv, type TestUser } from './helpers.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

describe('Auction setup (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let auctioneer: TestUser;
  let auctionId: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
    auctioneer = await createUser(app, 'AUCTIONEER');
    const res = await api(app, admin).post('/auctions').send({ name: 'Demo Setup Auction' }).expect(201);
    auctionId = res.body.data.id;
  });
  afterAll(async () => {
    await app.close();
  });

  describe('auction configuration', () => {
    it('creates an auction with the default rules', async () => {
      const res = await api(app, admin).get(`/auctions/${auctionId}`).expect(200);
      expect(res.body.data).toMatchObject({
        stage: 'SETUP',
        expectedPlayers: 66,
        expectedElite: 6,
        expectedBatchA: 24,
        expectedBatchB: 30,
        defaultPurse: 100000,
        maxPairsPerOwner: 5,
        maxElitePerOwner: 1,
        bidIncrements: [{ upTo: 10000, step: 500 }, { upTo: null, step: 1000 }],
      });
    });

    it('only admins create or change auctions', async () => {
      await api(app, auctioneer).post('/auctions').send({ name: 'Nope' }).expect(403);
      await api(app, auctioneer).patch(`/auctions/${auctionId}`).send({ countdownSeconds: 20 }).expect(403);
      await api(app, auctioneer).get(`/auctions/${auctionId}/readiness`).expect(200);
    });

    it('rejects invalid bid increment tiers', async () => {
      const res = await api(app, admin)
        .patch(`/auctions/${auctionId}`)
        .send({ bidIncrements: [{ upTo: 5000, step: 100 }] })
        .expect(400);
      expect(res.body.error.message).toMatch(/last tier/);
    });
  });

  describe('owners', () => {
    let a: Awaited<ReturnType<typeof addOwner>>;
    let b: Awaited<ReturnType<typeof addOwner>>;

    beforeAll(async () => {
      a = await addOwner(app, admin, auctionId);
      b = await addOwner(app, admin, auctionId);
    });

    it('new owners get the default purse and can sign in through their setup link', async () => {
      const me = await api(app, a.user).get('/auth/me').expect(200);
      expect(me.body.data.user.role).toBe('OWNER');
      expect(me.body.data.owners.map((o: { auction: { id: string } }) => o.auction.id)).toEqual([auctionId]);
      const owners = await api(app, admin).get(`/auctions/${auctionId}/owners`).expect(200);
      expect(owners.body.data.every((o: { purse: number }) => o.purse === 100000)).toBe(true);
    });

    it("an owner sees other owners' public details only", async () => {
      const res = await api(app, a.user).get(`/auctions/${auctionId}/owners`).expect(200);
      const self = res.body.data.find((o: { id: string }) => o.id === a.owner.id);
      const other = res.body.data.find((o: { id: string }) => o.id === b.owner.id);
      expect(self.mobile).toBe('+91 90000 11111');
      expect(self.user.email).toBe(a.user.email);
      // Staff notes about an owner are not shown to that owner.
      await api(app, admin).patch(`/auctions/${auctionId}/owners/${a.owner.id}`).send({ notes: 'Demo staff note' }).expect(200);
      const again = await api(app, a.user).get(`/auctions/${auctionId}/owners`).expect(200);
      expect(again.body.data.find((o: { id: string }) => o.id === a.owner.id).notes).toBeNull();
      expect(other).toEqual({ id: b.owner.id, auctionId, teamName: b.owner.teamName, photoUrl: null, logoUrl: null, purse: 100000, balance: 0, user: { name: 'Demo Owner' } });
    });

    it('owners cannot change owners or see auctions they are not part of', async () => {
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/${b.owner.id}`).send({ purse: 999999 }).expect(403);
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/${a.owner.id}`).send({ purse: 999999 }).expect(403);
      const other = await api(app, admin).post('/auctions').send({ name: 'Demo Other Auction' }).expect(201);
      const res = await api(app, a.user).get(`/auctions/${other.body.data.id}/players`).expect(403);
      expect(res.body.error.code).toBe('NOT_PARTICIPANT');
      const list = await api(app, a.user).get('/auctions').expect(200);
      expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([auctionId]);
    });

    it('rejects duplicate owners, duplicate team names and staff emails', async () => {
      await api(app, admin).post(`/auctions/${auctionId}/owners`).send({ name: 'Dup', email: a.user.email, teamName: 'Demo Unique' }).expect(409);
      await api(app, admin).post(`/auctions/${auctionId}/owners`).send({ name: 'Dup', email: 'fresh.dup@demo.test', teamName: a.owner.teamName }).expect(409);
      const res = await api(app, admin).post(`/auctions/${auctionId}/owners`).send({ name: 'Dup', email: admin.email, teamName: 'Demo Staff' }).expect(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });
  });

  describe('players', () => {
    it('numbers players sequentially; category and batch are independent', async () => {
      const combos = [
        { category: 'ELITE', batch: 'A' },
        { category: 'ELITE', batch: 'B' },
        { category: 'NORMAL', batch: 'A' },
        { category: 'NORMAL', batch: 'B' },
      ];
      const numbers: number[] = [];
      for (const c of combos) {
        const res = await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: `Demo ${c.category} ${c.batch}`, ...c }).expect(201);
        expect(res.body.data).toMatchObject(c);
        numbers.push(res.body.data.number);
      }
      expect(numbers).toEqual([numbers[0], numbers[0] + 1, numbers[0] + 2, numbers[0] + 3]);
    });

    it('requires both a category and a batch', async () => {
      await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo NoBatch', category: 'ELITE' }).expect(400);
      await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo Bad', category: 'ELITE', batch: 'C' }).expect(400);
    });

    it('uses the category base price unless the player overrides it', async () => {
      const elite = await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo E', category: 'ELITE', batch: 'A' }).expect(201);
      expect(elite.body.data.effectiveBasePrice).toBe(10000);
      const custom = await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo C', category: 'NORMAL', batch: 'B', basePrice: 3500 }).expect(201);
      expect(custom.body.data.effectiveBasePrice).toBe(3500);
      const reset = await api(app, admin).patch(`/auctions/${auctionId}/players/${custom.body.data.id}`).send({ basePrice: null }).expect(200);
      expect(reset.body.data.effectiveBasePrice).toBe(2000);
    });

    it('hides player mobile numbers and staff notes from owners', async () => {
      const owner = await addOwner(app, admin, auctionId);
      await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo Mobile', category: 'NORMAL', batch: 'A', mobile: '+91 90000 55555', notes: 'Demo staff note' }).expect(201);
      const staff = await api(app, admin).get(`/auctions/${auctionId}/players?search=Demo Mobile`).expect(200);
      expect(staff.body.data[0].mobile).toBe('+91 90000 55555');
      expect(staff.body.data[0].notes).toBe('Demo staff note');
      const own = await api(app, owner.user).get(`/auctions/${auctionId}/players?search=Demo Mobile`).expect(200);
      expect(own.body.data[0].mobile).toBeNull();
      expect(own.body.data[0].notes).toBeNull();
      await api(app, owner.user).post(`/auctions/${auctionId}/players`).send({ name: 'X', category: 'NORMAL', batch: 'A' }).expect(403);
    });

    it('imports a CSV all-or-nothing', async () => {
      const before = await api(app, admin).get(`/auctions/${auctionId}/players?pageSize=1`).expect(200);
      const bad = 'name,category,batch\nDemo Good,NORMAL,A\nDemo Bad,NORMAL,Z\n';
      const res = await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: bad }).expect(400);
      expect(res.body.error.code).toBe('CSV_INVALID');
      expect(res.body.error.details[0]).toMatch(/^Row 3/);
      const same = await api(app, admin).get(`/auctions/${auctionId}/players?pageSize=1`).expect(200);
      expect(same.body.meta.total).toBe(before.body.meta.total);

      const ok = await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: 'name,category,batch\nDemo One,normal,a\n"Demo, Two",ELITE,B\n' }).expect(201);
      expect(ok.body.data.imported).toBe(2);
    });

    it('bulk-changes category and batch', async () => {
      const list = await api(app, admin).get(`/auctions/${auctionId}/players?category=NORMAL&batch=A&pageSize=2`).expect(200);
      const ids = list.body.data.map((p: { id: string }) => p.id);
      await api(app, admin).post(`/auctions/${auctionId}/players/bulk-update`).send({ ids, batch: 'B' }).expect(201);
      const after = await api(app, admin).get(`/auctions/${auctionId}/players/${ids[0]}`).expect(200);
      expect(after.body.data.batch).toBe('B');
    });

    it('accepts real images and rejects disguised files', async () => {
      const p = await api(app, admin).post(`/auctions/${auctionId}/players`).send({ name: 'Demo Photo', category: 'NORMAL', batch: 'A' }).expect(201);
      const url = `/auctions/${auctionId}/players/${p.body.data.id}/photo`;
      const fake = await api(app, admin).post(url).attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', contentType: 'image/png' }).expect(400);
      expect(fake.body.error.code).toBe('FILE_TYPE');
      const ok = await api(app, admin).post(url).attach('file', PNG, { filename: 'p.png', contentType: 'image/png' }).expect(201);
      expect(ok.body.data.photoUrl).toMatch(/^\/uploads\/players\/[0-9a-f-]{36}\.png$/);
      await (await import('supertest')).default(app.getHttpServer()).get(ok.body.data.photoUrl).expect(200).expect('content-type', /image\/png/);
    });
  });

  describe('readiness and locking', () => {
    let fresh: string;

    beforeAll(async () => {
      fresh = (await api(app, admin).post('/auctions').send({ name: 'Demo Readiness Auction' }).expect(201)).body.data.id;
      for (let i = 0; i < 6; i++) await addOwner(app, admin, fresh);
      const csv = playersCsv([
        { category: 'ELITE', batch: 'A', count: 2 },
        { category: 'ELITE', batch: 'B', count: 4 },
        { category: 'NORMAL', batch: 'A', count: 34 },
        { category: 'NORMAL', batch: 'B', count: 26 },
      ]);
      await api(app, admin).post(`/auctions/${fresh}/players/import`).send({ csv }).expect(201);
    });

    it('flags the 24 + 30 ≠ 66 batch target conflict instead of correcting it', async () => {
      const res = await api(app, admin).get(`/auctions/${fresh}/readiness`).expect(200);
      const errors = res.body.data.checks.filter((c: { level: string }) => c.level === 'error').map((c: { key: string }) => c.key);
      expect(res.body.data.ready).toBe(false);
      expect(errors).toEqual(expect.arrayContaining(['config.batches', 'count.batchA']));
      expect(res.body.data.counts).toMatchObject({ owners: 6, players: 66, elite: 6, normal: 60, batchA: 36, batchB: 30, eliteBatchA: 2, eliteBatchB: 4 });
    });

    it('is ready once the targets match the registered data', async () => {
      await api(app, admin).patch(`/auctions/${fresh}`).send({ expectedBatchA: 36 }).expect(200);
      const res = await api(app, admin).get(`/auctions/${fresh}/readiness`).expect(200);
      expect(res.body.data.checks.filter((c: { level: string }) => c.level === 'error')).toEqual([]);
      expect(res.body.data.ready).toBe(true);
    });

    it('freezes rules, purses and the player list after the auction starts', async () => {
      await prisma.auction.update({ where: { id: fresh }, data: { stage: 'ELITE' } });
      const locked = await api(app, admin).patch(`/auctions/${fresh}`).send({ eliteBasePrice: 1 }).expect(409);
      expect(locked.body.error.code).toBe('AUCTION_LOCKED');
      await api(app, admin).patch(`/auctions/${fresh}`).send({ venue: 'Demo Hall 2' }).expect(200);

      const owners = await api(app, admin).get(`/auctions/${fresh}/owners`).expect(200);
      await api(app, admin).patch(`/auctions/${fresh}/owners/${owners.body.data[0].id}`).send({ purse: 1 }).expect(409);
      await api(app, admin).post(`/auctions/${fresh}/owners`).send({ name: 'Late', email: 'late.owner@demo.test', teamName: 'Demo Late' }).expect(409);

      const players = await api(app, admin).get(`/auctions/${fresh}/players?pageSize=2`).expect(200);
      const [p1, p2] = players.body.data;
      await api(app, admin).delete(`/auctions/${fresh}/players/${p1.id}`).expect(409);
      // Category/batch can still change for unsold players, but not for sold ones.
      await api(app, admin).patch(`/auctions/${fresh}/players/${p1.id}`).send({ batch: 'B' }).expect(200);
      await prisma.player.update({ where: { id: p2.id }, data: { status: 'SOLD', soldToOwnerId: owners.body.data[0].id, soldPrice: 2000 } });
      const sold = await api(app, admin).patch(`/auctions/${fresh}/players/${p2.id}`).send({ category: 'NORMAL' }).expect(409);
      expect(sold.body.error.code).toBe('PLAYER_SOLD');
    });

    it('keeps an audit trail visible to admins only', async () => {
      const res = await api(app, admin).get(`/auctions/${fresh}/audit-logs?pageSize=100`).expect(200);
      const actions = res.body.data.map((l: { action: string }) => l.action);
      expect(actions).toEqual(expect.arrayContaining(['auction.create', 'owner.create', 'player.import', 'auction.update', 'player.update']));
      await api(app, auctioneer).get(`/auctions/${fresh}/audit-logs`).expect(403);
    });
  });
});
