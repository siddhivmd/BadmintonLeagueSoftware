import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import type { UserRole } from '../src/generated/prisma/enums.js';
import { MailMessage, MailService } from '../src/mail/mail.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const PASSWORD = 'Test@12345';

export class CapturingMail {
  readonly sent: MailMessage[] = [];
  async send(m: MailMessage) {
    this.sent.push(m);
  }
  lastTo(email: string) {
    return [...this.sent].reverse().find((m) => m.to === email);
  }
}

export async function createTestApp() {
  const mail = new CapturingMail();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mail)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
  configureApp(app);
  await app.init();
  return { app, mail, prisma: app.get(PrismaService) };
}

export const tag = () => randomUUID().slice(0, 8);
export const uniqueEmail = (prefix: string) => `${prefix}.${tag()}@demo.test`;

export interface TestUser {
  id: string;
  email: string;
  token: string;
  cookie: string;
}

export function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('sx_rt='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie.split(';')[0];
}

export async function login(app: NestExpressApplication, email: string, password = PASSWORD): Promise<TestUser> {
  const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password }).expect(200);
  return { id: res.body.data.user.id, email, token: res.body.data.accessToken, cookie: refreshCookie(res) };
}

/** Creates an account directly in the database and signs it in. */
export async function createUser(app: NestExpressApplication, role: UserRole, prefix: string = role.toLowerCase()) {
  const prisma = app.get(PrismaService);
  const email = uniqueEmail(prefix);
  await prisma.user.create({ data: { email, name: `Demo ${prefix}`, role, passwordHash: await argon2.hash(PASSWORD) } });
  return login(app, email);
}

/** Authenticated request builder. */
export function api(app: NestExpressApplication, user?: TestUser) {
  const server = app.getHttpServer();
  const wrap = (r: request.Test) => (user ? r.set('authorization', `Bearer ${user.token}`) : r);
  return {
    get: (url: string) => wrap(request(server).get(`/api/v1${url}`)),
    post: (url: string) => wrap(request(server).post(`/api/v1${url}`)),
    patch: (url: string) => wrap(request(server).patch(`/api/v1${url}`)),
    delete: (url: string) => wrap(request(server).delete(`/api/v1${url}`)),
  };
}

export function tokenFromSetupUrl(url: string) {
  return new URL(url).searchParams.get('token')!;
}

/** Admin adds an owner; the owner sets a password through the setup link and signs in. */
export async function addOwner(app: NestExpressApplication, admin: TestUser, auctionId: string, teamName = `Demo Team ${tag()}`) {
  const email = uniqueEmail('owner');
  const res = await api(app, admin)
    .post(`/auctions/${auctionId}/owners`)
    .send({ name: 'Demo Owner', email, teamName, mobile: '+91 90000 11111', tshirtSize: 'M' })
    .expect(201);
  await api(app)
    .post('/auth/reset-password')
    .send({ token: tokenFromSetupUrl(res.body.data.setupUrl), password: PASSWORD })
    .expect(200);
  return { owner: res.body.data.owner as { id: string; teamName: string }, user: await login(app, email) };
}

export function playersCsv(rows: { category: 'ELITE' | 'NORMAL'; batch: 'A' | 'B'; count: number }[]) {
  const lines = ['name,category,batch,city'];
  let n = 0;
  for (const r of rows) for (let i = 0; i < r.count; i++) lines.push(`Demo Player ${++n},${r.category},${r.batch},Demo City`);
  return lines.join('\n');
}
