import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { api, CapturingMail, createTestApp, createUser, login, PASSWORD, refreshCookie, tokenFromSetupUrl, uniqueEmail } from './helpers.js';

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let mail: CapturingMail;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, mail } = await createTestApp());
  });
  afterAll(async () => {
    await app.close();
  });

  it('signs in, sets an httpOnly refresh cookie and never returns secrets', async () => {
    const user = await createUser(app, 'ADMIN');
    const res = await http().post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
    expect(res.body.data.user.role).toBe('ADMIN');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|refreshToken/);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sx_rt='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('has no public self-registration', async () => {
    await http().post('/api/v1/auth/register').send({ name: 'X', email: uniqueEmail('x'), password: PASSWORD }).expect(404);
  });

  it('rejects invalid logins with the same message for unknown emails', async () => {
    const user = await createUser(app, 'OWNER');
    const wrong = await http().post('/api/v1/auth/login').send({ email: user.email, password: 'Wrong123x' }).expect(401);
    const unknown = await http().post('/api/v1/auth/login').send({ email: uniqueEmail('nobody'), password: PASSWORD }).expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it('protects routes: missing, malformed and expired tokens are rejected', async () => {
    const user = await createUser(app, 'OWNER');
    await http().get('/api/v1/auth/me').expect(401);
    await http().get('/api/v1/auth/me').set('authorization', 'Bearer not-a-jwt').expect(401);
    const expired = await new JwtService().signAsync(
      { sub: user.id, exp: Math.floor(Date.now() / 1000) - 60 },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    const res = await http().get('/api/v1/auth/me').set('authorization', `Bearer ${expired}`).expect(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
    await http().get('/api/v1/auth/me').set('authorization', `Bearer ${user.token}`).expect(200);
  });

  it('rotates refresh tokens and revokes the family when an old token is reused', async () => {
    const user = await createUser(app, 'OWNER');
    await http().post('/api/v1/auth/refresh').set('cookie', user.cookie).expect(403); // missing CSRF header
    const first = await http().post('/api/v1/auth/refresh').set('cookie', user.cookie).set('x-sx-csrf', '1').expect(200);
    const rotated = refreshCookie(first);
    expect(rotated).not.toBe(user.cookie);
    await http().post('/api/v1/auth/refresh').set('cookie', user.cookie).set('x-sx-csrf', '1').expect(401);
    await http().post('/api/v1/auth/refresh').set('cookie', rotated).set('x-sx-csrf', '1').expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const user = await createUser(app, 'OWNER');
    await http().post('/api/v1/auth/logout').set('cookie', user.cookie).set('x-sx-csrf', '1').expect(200);
    await http().post('/api/v1/auth/refresh').set('cookie', user.cookie).set('x-sx-csrf', '1').expect(401);
  });

  it('resets a password with a single-use token and signs out other sessions', async () => {
    const user = await createUser(app, 'OWNER');
    await http().post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(202);
    const older = tokenFromSetupUrl(mail.lastTo(user.email)!.text.split(': ')[1]);
    await http().post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(202);
    await http().post('/api/v1/auth/forgot-password').send({ email: uniqueEmail('ghost') }).expect(202);
    const token = tokenFromSetupUrl(mail.lastTo(user.email)!.text.split(': ')[1]);
    // Asking again makes the earlier link useless.
    expect(token).not.toBe(older);
    await http().post('/api/v1/auth/reset-password').send({ token: older, password: 'NewPass123' }).expect(400);
    await http().post('/api/v1/auth/reset-password').send({ token, password: 'NewPass123' }).expect(200);
    await http().post('/api/v1/auth/reset-password').send({ token, password: 'Other1234' }).expect(400);
    await http().post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD }).expect(401);
    await login(app, user.email, 'NewPass123');
    await http().post('/api/v1/auth/refresh').set('cookie', user.cookie).set('x-sx-csrf', '1').expect(401);
  });

  it('admins create staff accounts that are activated through a one-time setup link', async () => {
    const admin = await createUser(app, 'ADMIN');
    const owner = await createUser(app, 'OWNER');
    const email = uniqueEmail('auctioneer');
    await api(app, owner).post('/users').send({ name: 'Demo Auctioneer', email, role: 'AUCTIONEER' }).expect(403);
    await api(app, admin).post('/users').send({ name: 'Demo Owner', email, role: 'OWNER' }).expect(400);
    const res = await api(app, admin).post('/users').send({ name: 'Demo Auctioneer', email, role: 'AUCTIONEER' }).expect(201);
    await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(401); // no password yet
    await http().post('/api/v1/auth/reset-password').send({ token: tokenFromSetupUrl(res.body.data.setupUrl), password: PASSWORD }).expect(200);
    const auctioneer = await login(app, email);
    expect((await api(app, auctioneer).get('/auth/me').expect(200)).body.data.user.role).toBe('AUCTIONEER');

    await api(app, admin).patch(`/users/${auctioneer.id}`).send({ isActive: false }).expect(200);
    await api(app, auctioneer).get('/auth/me').expect(401);
  });
});
