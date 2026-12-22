import type { NestExpressApplication } from '@nestjs/platform-express';
import { strFromU8, unzipSync } from 'fflate';
import type request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { addOwner, api, createTestApp, createUser, type TestUser } from './helpers.js';

const CSV = ['name,category,batch,mobile', 'Demo Ace,ELITE,A,9000000001', 'Demo Bolt,NORMAL,B,9000000002', 'Demo Cruz,NORMAL,A,9000000003'].join('\n');

/** Collects a binary body as a Buffer. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('Reports and exports', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let auctioneer: TestUser;
  let auctionId: string;
  let a: Awaited<ReturnType<typeof addOwner>>;
  let b: Awaited<ReturnType<typeof addOwner>>;
  let outsider: Awaited<ReturnType<typeof addOwner>>;

  const get = (u: TestUser, report: string, format = 'csv') =>
    api(app, u).get(`/auctions/${auctionId}/reports/${report}?format=${format}`).buffer(true).parse(binary);
  const text = async (u: TestUser, report: string) => ((await get(u, report).expect(200)).body as Buffer).toString('utf8');

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await createUser(app, 'ADMIN');
    auctioneer = await createUser(app, 'AUCTIONEER');
    auctionId = (await api(app, admin).post('/auctions').send({ name: 'Demo Reports Auction', expectedOwners: 2, expectedPlayers: 3, expectedElite: 1, expectedNormal: 2, expectedBatchA: 2, expectedBatchB: 1, batchAPerOwner: 1, maxPlayersPerOwner: 2, maxPairsPerOwner: 1 }).expect(201)).body.data.id;
    await api(app, admin).post(`/auctions/${auctionId}/players/import`).send({ csv: CSV }).expect(201);
    a = await addOwner(app, admin, auctionId, 'Demo Report A');
    b = await addOwner(app, admin, auctionId, 'Demo Report B');
    const other = (await api(app, admin).post('/auctions').send({ name: 'Demo Other Auction' }).expect(201)).body.data.id;
    outsider = await addOwner(app, admin, other, 'Demo Outsider');

    await api(app, auctioneer).post(`/auctions/${auctionId}/live/start`).expect(200);
    const ace = await prisma.player.findFirstOrThrow({ where: { auctionId, name: 'Demo Ace' } });
    await prisma.player.update({ where: { id: ace.id }, data: { status: 'SOLD', soldToOwnerId: a.owner.id, soldPrice: 12000, soldAt: new Date() } });
    await api(app, admin).post(`/auctions/${auctionId}/purse/adjust`).send({ ownerId: a.owner.id, amount: 500, reason: 'Demo bonus A' }).expect(200);
    await api(app, admin).post(`/auctions/${auctionId}/purse/adjust`).send({ ownerId: b.owner.id, amount: -300, reason: 'Demo fine B' }).expect(200);
    await api(app, admin).post(`/auctions/${auctionId}/registration/payments`).send({ ownerId: a.owner.id, amount: 5000, method: 'UPI', reference: 'DEMO-UPI-A' }).expect(201);
    await api(app, admin).post(`/auctions/${auctionId}/registration/payments`).send({ ownerId: b.owner.id, amount: 2500, method: 'CASH', reference: 'DEMO-CASH-B' }).expect(201);
  });
  afterAll(async () => app.close());

  it('sends a CSV download with a safe filename', async () => {
    const res = await get(admin, 'results').expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="demo-reports-auction-results-\d{4}-\d{2}-\d{2}\.csv"$/);
    const body = (res.body as Buffer).toString('utf8');
    expect(body).toContain('Demo Ace');
    expect(body).toContain('Demo Report A,12000');
  });

  it('shows player mobiles to staff only', async () => {
    expect(await text(auctioneer, 'results')).toContain('9000000001');
    const owner = await text(a.user, 'results');
    expect(owner).not.toContain('9000000001');
    expect(owner.split('\r\n')[0]).not.toContain('Mobile');
  });

  it('limits private reports to the owner’s own team', async () => {
    const ledgerA = await text(a.user, 'ledger');
    expect(ledgerA).toContain('Demo bonus A');
    expect(ledgerA).not.toContain('Demo fine B');
    const regB = await text(b.user, 'registration');
    expect(regB).toContain('DEMO-CASH-B');
    expect(regB).not.toContain('DEMO-UPI-A');
    const staff = await text(admin, 'ledger');
    expect(staff).toContain('Demo bonus A');
    expect(staff).toContain('Demo fine B');
  });

  it('enforces who may download each report', async () => {
    await get(a.user, 'squads').expect(200);
    await get(a.user, 'pairs').expect(200);
    await get(a.user, 'tshirts').expect(403);
    await get(auctioneer, 'tshirts').expect(200);
    await get(auctioneer, 'activity').expect(403);
    expect(await text(admin, 'activity')).toContain('purse.adjust');
    await get(outsider.user, 'results').expect(403);
    await api(app).get(`/auctions/${auctionId}/reports/results`).expect(401);
    await get(admin, 'passwords').expect(404);
    await get(admin, 'results', 'docx').expect(400);
  });

  it('builds Excel and PDF files', async () => {
    const xlsx = await get(admin, 'squads', 'xlsx').expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    const sheet = strFromU8(unzipSync(new Uint8Array(xlsx.body as Buffer))['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('Demo Ace');
    expect(sheet).toContain('<v>12000</v>');

    const pdf = await get(admin, 'registration', 'pdf').expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
