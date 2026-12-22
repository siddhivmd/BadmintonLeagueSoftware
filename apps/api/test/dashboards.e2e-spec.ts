import type { NestExpressApplication } from '@nestjs/platform-express';
import { io, type Socket } from 'socket.io-client';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const RULES = {
  roomBidding: false,
  expectedOwners: 2,
  expectedPlayers: 4,
  expectedElite: 1,
  expectedNormal: 3,
  expectedBatchA: 2,
  expectedBatchB: 2,
  maxPlayersPerOwner: 2,
  batchAPerOwner: 1,
  maxPairsPerOwner: 1,
  defaultPurse: 20000,
  eliteBasePrice: 5000,
  normalBasePrice: 1000,
};
const CSV = 'name,category,batch,mobile\nDemo Star,ELITE,A,+91 90000 70001\nDemo N1,NORMAL,A,+91 90000 70002\nDemo N2,NORMAL,B,+91 90000 70003\nDemo N3,NORMAL,B,+91 90000 70004';

describe('Dashboards, squads and the big screen', () => {
  let app: NestExpressApplication;
  let admin: TestUser;
  let auctioneer: TestUser;
  let auctionId: string;
  let a: Awaited<ReturnType<typeof addOwner>>;
  let b: Awaited<ReturnType<typeof addOwner>>;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
    auctioneer = await createUser(app, 'AUCTIONEER');
    auctionId = (await api(app, admin).post('/auctions').send({ name: 'Demo Screen Auction', ...RULES }).expect(201)).body.data.id;
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV }).expect(201);
    a = await addOwner(app, admin, auctionId, 'Demo Screen A');
    b = await addOwner(app, admin, auctionId, 'Demo Screen B');
  });
  afterAll(async () => app.close());

  describe('big-screen link', () => {
    it('is managed by staff only and never leaks through other endpoints', async () => {
      expect((await api(app, auctioneer).get(`/auctions/${auctionId}/display-link`).expect(200)).body.data.url).toBeNull();
      await api(app, auctioneer).post(`/auctions/${auctionId}/display-link`).expect(403);
      await api(app, a.user).get(`/auctions/${auctionId}/display-link`).expect(403);

      const url = (await api(app, admin).post(`/auctions/${auctionId}/display-link`).expect(200)).body.data.url as string;
      expect(url).toMatch(/\/display\/[A-Za-z0-9_-]{43}$/);
      const token = url.split('/').pop()!;

      for (const user of [admin, a.user]) {
        const one = await api(app, user).get(`/auctions/${auctionId}`).expect(200);
        const list = await api(app, user).get('/auctions').expect(200);
        expect(JSON.stringify([one.body, list.body])).not.toContain(token);
        expect(one.body.data.displayToken).toBeUndefined();
      }

      // Public, read-only, no login. No mobile numbers.
      const screen = await api(app).get(`/display/${token}`).expect(200);
      expect(screen.body.data.snapshot).toMatchObject({ auctionId, stage: 'SETUP' });
      expect(screen.body.data.squads.teams).toHaveLength(2);
      expect(JSON.stringify(screen.body)).not.toContain('70001');
      await api(app).get('/display/not-a-real-token').expect(404);
      await api(app).get(`/display/${'x'.repeat(43)}`).expect(404);
      await api(app).post(`/auctions/${auctionId}/live/start`).expect(401);

      // Rotating cuts off the old link; removing cuts off all.
      const next = (await api(app, admin).post(`/auctions/${auctionId}/display-link`).expect(200)).body.data.url as string;
      await api(app).get(`/display/${token}`).expect(404);
      await api(app).get(`/display/${next.split('/').pop()}`).expect(200);
      await api(app, admin).delete(`/auctions/${auctionId}/display-link`).expect(200);
      await api(app).get(`/display/${next.split('/').pop()}`).expect(404);
    });

    it('streams to a screen over the socket and drops it when the link changes', async () => {
      const url = (await api(app, admin).post(`/auctions/${auctionId}/display-link`).expect(200)).body.data.url as string;
      const other = (await api(app, admin).post('/auctions').send({ name: 'Demo Other Screen' }).expect(201)).body.data.id as string;
      await app.listen(0);
      const port = (app.getHttpServer().address() as { port: number }).port;
      const screen: Socket = io(`http://127.0.0.1:${port}/live`, { auth: { displayToken: url.split('/').pop() }, transports: ['websocket'], forceNew: true });
      try {
        expect(await screen.emitWithAck('join', { auctionId: other })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
        expect(await screen.emitWithAck('join', { auctionId })).toMatchObject({ ok: true, data: { auctionId } });
        const dropped = new Promise<void>((resolve) => screen.once('disconnect', () => resolve()));
        await api(app, admin).post(`/auctions/${auctionId}/display-link`).expect(200);
        await dropped;
      } finally {
        screen.disconnect();
      }
    });
  });

  describe('team links', () => {
    type Link = { ownerId: string; url: string | null };
    const tokenOf = (links: Link[], ownerId: string) => links.find((l) => l.ownerId === ownerId)!.url!.split('/').pop()!;

    it('are managed by admins, are view only and never leak', async () => {
      const path = `/auctions/${auctionId}/team-links`;
      await api(app).get(path).expect(401);
      for (const user of [auctioneer, a.user]) {
        await api(app, user).get(path).expect(403);
        await api(app, user).post(path).expect(403);
        await api(app, user).post(`/auctions/${auctionId}/owners/${a.owner.id}/team-link`).expect(403);
      }
      const links = (await api(app, admin).post(path).expect(200)).body.data as Link[];
      expect(links).toHaveLength(2);
      const tokenA = tokenOf(links, a.owner.id);
      const tokenB = tokenOf(links, b.owner.id);
      expect(tokenA).not.toBe(tokenB);
      // Creating again keeps the links already sent out.
      expect((await api(app, admin).post(path).expect(200)).body.data).toEqual(links);

      const view = await api(app).get(`/team/${tokenA}`).expect(200);
      expect(view.body.data).toMatchObject({ ownerId: a.owner.id, snapshot: { auctionId } });
      expect(JSON.stringify(view.body)).not.toMatch(/70001|@|viewToken|"mobile"|"notes"/);
      for (const user of [admin, auctioneer, a.user, b.user]) {
        const owners = await api(app, user).get(`/auctions/${auctionId}/owners`).expect(200);
        expect(JSON.stringify(owners.body)).not.toMatch(/viewToken/);
        expect(JSON.stringify(owners.body)).not.toContain(tokenA);
      }
      // The secret is not a login and not a big-screen link.
      await api(app).get(`/display/${tokenA}`).expect(404);
      await api(app).get(`/auctions/${auctionId}/live`).set('authorization', `Bearer ${tokenA}`).expect(401);
      await api(app).get('/team/nope').expect(404);

      const next = (await api(app, admin).post(`/auctions/${auctionId}/owners/${a.owner.id}/team-link`).expect(200)).body.data as Link[];
      await api(app).get(`/team/${tokenA}`).expect(404);
      await api(app).get(`/team/${tokenOf(next, a.owner.id)}`).expect(200);
      await api(app, admin).delete(`/auctions/${auctionId}/owners/${a.owner.id}/team-link`).expect(200);
      await api(app).get(`/team/${tokenOf(next, a.owner.id)}`).expect(404);
      await api(app).get(`/team/${tokenB}`).expect(200);
    });

    it('stream over the socket and are cut off when replaced', async () => {
      const links = (await api(app, admin).post(`/auctions/${auctionId}/team-links`).expect(200)).body.data as Link[];
      const port = (app.getHttpServer().address() as { port: number }).port;
      const open = (ownerId: string): Socket => io(`http://127.0.0.1:${port}/live`, { auth: { teamToken: tokenOf(links, ownerId) }, transports: ['websocket'], forceNew: true });
      const [sa, sb] = [open(a.owner.id), open(b.owner.id)];
      try {
        for (const s of [sa, sb]) expect(await s.emitWithAck('join', { auctionId })).toMatchObject({ ok: true, data: { auctionId } });
        // Changing the big-screen link leaves team links alone.
        await api(app, admin).post(`/auctions/${auctionId}/display-link`).expect(200);
        const dropped = new Promise<void>((resolve) => sa.once('disconnect', () => resolve()));
        await api(app, admin).post(`/auctions/${auctionId}/owners/${a.owner.id}/team-link`).expect(200);
        await dropped;
        expect(sb.connected).toBe(true);
      } finally {
        sa.disconnect();
        sb.disconnect();
      }
    });
  });

  describe('squads', () => {
    it('shows bought players, spend and needs to everyone in the auction', async () => {
      const live = (u: TestUser, action: string, body: object = {}) => api(app, u).post(`/auctions/${auctionId}/live/${action}`).send(body);
      await live(auctioneer, 'start').expect(200);
      await live(auctioneer, 'next').expect(200);
      await live(a.user, 'bid', { amount: 5000 }).expect(200);
      await live(b.user, 'bid', { amount: 5500 }).expect(200);
      await live(auctioneer, 'sell').expect(200);

      const res = await api(app, a.user).get(`/auctions/${auctionId}/squads`).expect(200);
      const teamB = res.body.data.teams.find((t: { ownerId: string }) => t.ownerId === b.owner.id);
      expect(teamB).toMatchObject({ balance: 14500, spent: 5500, counts: { players: 1, elite: 1, batchA: 1 }, needs: { places: 1, batchA: 0 } });
      expect(teamB.players[0]).toMatchObject({ name: 'Demo Star', price: 5500 });
      expect(teamB.players[0].mobile).toBeUndefined();
      expect(res.body.data.summary).toMatchObject({ sold: 1, spent: 5500, avgElite: 5500, avgNormal: null });
      expect(res.body.data.summary.topBuys[0]).toMatchObject({ name: 'Demo Star', teamName: 'Demo Screen B', price: 5500 });

      const outsider = await addOwner(app, admin, (await api(app, admin).post('/auctions').send({ name: 'Demo Elsewhere' }).expect(201)).body.data.id);
      await api(app, outsider.user).get(`/auctions/${auctionId}/squads`).expect(403);
    });
  });

  describe('owner self-service', () => {
    it('lets an owner edit only their mobile, T-shirt and photo', async () => {
      const res = await api(app, a.user).patch(`/auctions/${auctionId}/owners/me`).send({ mobile: '+91 90000 22222', tshirtSize: 'XL', tshirtQty: 2 }).expect(200);
      expect(res.body.data).toMatchObject({ id: a.owner.id, mobile: '+91 90000 22222', tshirtSize: 'XL', tshirtQty: 2 });
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/me`).send({ purse: 999999 }).expect(400);
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/me`).send({ teamName: 'Hacked' }).expect(400);
      await api(app, a.user).patch(`/auctions/${auctionId}/owners/me`).send({ tshirtSize: 'HUGE' }).expect(400);
      await api(app, admin).patch(`/auctions/${auctionId}/owners/me`).send({ tshirtSize: 'L' }).expect(403);

      const photo = await api(app, a.user).post(`/auctions/${auctionId}/owners/me/photo`).attach('file', PNG, { filename: 'me.png', contentType: 'image/png' }).expect(201);
      expect(photo.body.data.photoUrl).toMatch(/^\/uploads\/owners\//);
      await api(app, a.user).post(`/auctions/${auctionId}/owners/${b.owner.id}/photo`).attach('file', PNG, { filename: 'x.png', contentType: 'image/png' }).expect(403);

      const owners = (await api(app, admin).get(`/auctions/${auctionId}/owners`).expect(200)).body.data;
      expect(owners.find((o: { id: string }) => o.id === b.owner.id).tshirtSize).toBe('M');
    });
  });
});
