import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { env, type WhatsAppConfig } from '../src/config/env.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { WhatsAppService } from '../src/whatsapp/whatsapp.service.js';
import { addOwner, api, createTestApp, createUser, tag, type TestUser } from './helpers.js';

const LIVE: WhatsAppConfig = { mode: 'live', token: 'demo-token', phoneNumberId: '1234567890', apiVersion: 'v23.0', appSecret: 'demo-app-secret', verifyToken: 'demo-verify-token-123' };

describe('WhatsApp notifications', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let auctionId: string;
  let optedIn: Awaited<ReturnType<typeof addOwner>>;
  let notOpted: Awaited<ReturnType<typeof addOwner>>;
  const original = env().whatsapp;
  // The test database is not wiped between runs: provider ids must be unique per run.
  const wamid = `wamid.DEMO-${tag()}`;
  // Messages still queued by earlier runs would be picked up by processQueue here.
  const clearQueue = () => prisma.whatsAppMessage.updateMany({ where: { status: 'QUEUED' }, data: { status: 'FAILED', error: 'Cleared by test run', nextAttemptAt: null } });

  const pay = (ownerId: string, amount: number) => api(app, admin).post(`/auctions/${auctionId}/registration/payments`).send({ ownerId, amount, method: 'UPI' }).expect(201);
  const messages = async () => (await api(app, admin).get(`/auctions/${auctionId}/whatsapp/messages?pageSize=100`).expect(200)).body.data as { ownerId: string; status: string; toNumber: string | null; preview: string; error: string | null; id: string }[];

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await clearQueue();
    admin = await createUser(app, 'ADMIN');
    auctionId = (await api(app, admin).post('/auctions').send({ name: 'Demo WhatsApp Auction', venue: 'Demo Arena', registrationFee: 5000 }).expect(201)).body.data.id;
    optedIn = await addOwner(app, admin, auctionId, 'Demo WA Yes');
    notOpted = await addOwner(app, admin, auctionId, 'Demo WA No');
    // The owner agrees from their own profile.
    await api(app, optedIn.user).patch(`/auctions/${auctionId}/owners/me`).send({ whatsappOptIn: true }).expect(200);
  });
  afterAll(async () => {
    await clearQueue();
    Object.assign(env(), { whatsapp: original });
    await app.close();
  });

  it('test mode records messages without sending, and skips owners who did not opt in', async () => {
    expect(env().whatsapp.mode).toBe('test');
    await pay(optedIn.owner.id, 2000);
    await pay(notOpted.owner.id, 5000);
    const rows = await messages();
    const yes = rows.find((m) => m.ownerId === optedIn.owner.id)!;
    expect(yes).toMatchObject({ status: 'TEST', toNumber: '919000011111' });
    expect(yes.preview).toBe('Registration payment of ₹2,000 received for Demo WA Yes. Paid so far: ₹2,000. Still due: ₹3,000.');
    expect(rows.find((m) => m.ownerId === notOpted.owner.id)).toMatchObject({ status: 'SKIPPED', error: 'Owner has not opted in to WhatsApp' });

    const status = (await api(app, admin).get(`/auctions/${auctionId}/whatsapp/status`).expect(200)).body.data;
    expect(status).toMatchObject({ mode: 'test', owners: { total: 2, optedIn: 1, withMobile: 2 } });
  });

  it('is admin only', async () => {
    const auctioneer = await createUser(app, 'AUCTIONEER');
    await api(app, optedIn.user).get(`/auctions/${auctionId}/whatsapp/messages`).expect(403);
    await api(app, auctioneer).post(`/auctions/${auctionId}/whatsapp/reminder`).expect(403);
    // Webhook does not exist in test mode.
    await api(app).get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1').expect(404);
  });

  it('live mode sends queued messages, retries server errors and fails on bad requests', async () => {
    Object.assign(env(), { whatsapp: LIVE });
    const res = (await api(app, admin).post(`/auctions/${auctionId}/whatsapp/reminder`).expect(201)).body.data;
    expect(res).toEqual({ queued: 1, test: 0, skipped: 1 });

    const calls: { url: string; auth: string; body: { to: string; template: { name: string } } }[] = [];
    let reply = () => new Response(JSON.stringify({ error: { message: 'Temporarily unavailable', code: 2 } }), { status: 503 });
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: (init.headers as Record<string, string>).authorization, body: JSON.parse(init.body as string) });
      return reply();
    }) as unknown as typeof fetch;
    const svc = app.get(WhatsAppService);

    expect(await svc.processQueue(fakeFetch)).toBe(1);
    expect(calls[0]).toMatchObject({ url: 'https://graph.facebook.com/v23.0/1234567890/messages', auth: 'Bearer demo-token', body: { to: '919000011111', template: { name: 'shuttlex_auction_reminder' } } });
    let msg = (await messages()).find((m) => m.preview.startsWith('Reminder') && m.ownerId === optedIn.owner.id)!;
    expect(msg.status).toBe('QUEUED'); // retried later
    expect(await svc.processQueue(fakeFetch)).toBe(0); // not due yet

    reply = () => new Response(JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: wamid }] }), { status: 200 });
    await prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { nextAttemptAt: new Date() } });
    expect(await svc.processQueue(fakeFetch)).toBe(1);
    msg = (await messages()).find((m) => m.id === msg.id)!;
    expect(msg.status).toBe('SENT');

    // A permanent error fails at once; an admin can retry it.
    await pay(optedIn.owner.id, 1000);
    reply = () => new Response(JSON.stringify({ error: { message: 'Template name does not exist', code: 132001 } }), { status: 404 });
    expect(await svc.processQueue(fakeFetch)).toBe(1);
    const failed = (await messages()).find((m) => m.status === 'FAILED')!;
    expect(failed.error).toContain('Template name does not exist');
    await api(app, admin).post(`/auctions/${auctionId}/whatsapp/messages/${failed.id}/retry`).expect(200);
    await api(app, admin).post(`/auctions/${auctionId}/whatsapp/messages/${msg.id}/retry`).expect(409);
  });

  it('accepts only signed webhook calls and moves delivery status forward', async () => {
    Object.assign(env(), { whatsapp: LIVE });
    const challenge = await api(app).get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=demo-verify-token-123&hub.challenge=987654').expect(200);
    expect(challenge.text).toBe('987654');
    await api(app).get('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=987654').expect(403);

    const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: wamid, status: 'read' }, { id: 'wamid.UNKNOWN', status: 'read' }] } }] }] });
    const sig = `sha256=${createHmac('sha256', 'demo-app-secret').update(body).digest('hex')}`;
    const post = (s: string) => request(app.getHttpServer()).post('/api/v1/webhooks/whatsapp').set('content-type', 'application/json').set('x-hub-signature-256', s).send(body);
    await post('sha256=' + '0'.repeat(64)).expect(403);
    expect((await post(sig).expect(200)).body.data).toEqual({ updated: 1 });
    expect((await prisma.whatsAppMessage.findUnique({ where: { providerMessageId: wamid } }))?.status).toBe('READ');
  });

  it('serves only uploaded image paths', async () => {
    const server = request(app.getHttpServer());
    await server.get('/uploads/players/..%2F..%2Fpackage.json').expect(404);
    await server.get('/uploads/.nest-storage/meta').expect(404);
    await server.get(`/uploads/players/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}.png`).expect(404);
  });
});
