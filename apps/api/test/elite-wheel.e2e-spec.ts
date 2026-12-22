import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

describe('Elite wheel and graded rounds', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
  });
  afterAll(async () => app.close());

  it('sends owners to their own team, shares the rest one each for free, then draws A+, A, B', async () => {
    const id = (await api(app, admin).post('/auctions').send({ name: 'Demo Wheel', eliteWheel: true, batchAPerOwner: 0, maxPlayersPerOwner: 4, maxPairsPerOwner: 1, defaultPurse: 20000, normalBasePrice: 1000 }).expect(201)).body.data.id as string;
    const teams = [];
    for (const t of ['Demo One', 'Demo Two', 'Demo Three']) teams.push(await addOwner(app, admin, id, t));
    const add = async (name: string, extra: object) => (await api(app, admin).post(`/auctions/${id}/players`).send({ name, category: 'NORMAL', batch: 'B', ...extra }).expect(201)).body.data.id as string;
    await add('Elite 1', { category: 'ELITE' });
    await add('Elite 2', { category: 'ELITE' });
    const boss = await add('Elite Owner', { category: 'ELITE', ownTeamId: teams[1].owner.id });
    await add('B 1', { grade: 'B' });
    await add('A 1', { grade: 'A' });
    await add('Plus 1', { grade: 'A_PLUS' });
    await add('Plus 2', { grade: 'A_PLUS' });
    await api(app, admin).post(`/auctions/${id}/players`).send({ name: 'Wrong team', category: 'ELITE', batch: 'A', ownTeamId: boss }).expect(400);

    const act = (a: string, body: object = {}, as = admin) => api(app, as).post(`/auctions/${id}/live/${a}`).send(body);
    let s = (await act('start', { overrideErrors: true }).expect(200)).body.data;
    expect(s.wheel).toMatchObject({ remaining: 3, ownerIds: [], next: { name: 'Elite Owner' } });
    expect((await act('next').expect(409)).body.error.code).toBe('USE_WHEEL');
    await act('spin', {}, teams[0].user).expect(403);

    s = (await act('spin').expect(200)).body.data;
    expect(s.lastResult).toMatchObject({ ownerId: teams[1].owner.id, wheelOwnerIds: [], price: 0 });
    expect([...s.wheel.ownerIds].sort()).toEqual([teams[0].owner.id, teams[2].owner.id].sort());
    s = (await act('spin').expect(200)).body.data;
    expect(s.lastResult.wheelOwnerIds).toHaveLength(2);
    expect(s.lastResult.wheelOwnerIds).toContain(s.lastResult.ownerId);
    s = (await act('spin').expect(200)).body.data;
    expect(s.teams.map((t: { elite: number; balance: number }) => [t.elite, t.balance])).toEqual([[1, 20000], [1, 20000], [1, 20000]]);
    expect((await act('spin').expect(409)).body.error.code).toBe('POOL_EMPTY');
    expect(await prisma.auditLog.count({ where: { auctionId: id, action: 'lot.wheel' } })).toBe(3);

    // Undoing a draw puts the player back on the wheel, with only the free team on it.
    const last = s.lastResult;
    s = (await api(app, admin).post(`/auctions/${id}/players/${last.player.id}/undo-sale`).send({ reason: 'Demo mistake' }).expect(200)).body.data;
    expect(s.wheel).toMatchObject({ remaining: 1, ownerIds: [last.ownerId] });
    await act('spin').expect(200);

    s = (await act('advance').expect(200)).body.data;
    expect(s.wheel).toBeNull();
    expect(s.group).toEqual({ grade: 'A_PLUS', remaining: 2 });
    const order = [];
    for (let i = 0; i < 4; i++) {
      s = (await act('next').expect(200)).body.data;
      order.push(s.lot.player.grade);
      await act('unsold').expect(200);
    }
    expect(order).toEqual(['A_PLUS', 'A_PLUS', 'A', 'B']);
  });
});
