import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { AuctionAccessService } from '../auctions/auction-access.service.js';
import type { AuthUser } from '../common/auth/types.js';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LiveStateService } from './live-state.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const room = (auctionId: string) => `auction:${auctionId}`;
export const DISPLAY_TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

type Ack = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };

/**
 * Push channel for live auction state. Read-only: every change goes through the REST API
 * (validated, audited), then the new snapshot is broadcast to the auction's room.
 */
@WebSocketGateway({ namespace: '/live', cors: { origin: env().webOrigin, credentials: true } })
export class LiveGateway implements OnGatewayInit {
  private readonly logger = new Logger(LiveGateway.name);
  @WebSocketServer() private server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly access: AuctionAccessService,
    private readonly state: LiveStateService,
  ) {}

  /** Authenticates in middleware, so no message is handled before the user is known. */
  afterInit(server: Namespace) {
    server.use((socket, next) => {
      this.authenticate(socket).then(
        (who) => {
          if ('displayAuctionId' in who) socket.data.displayAuctionId = who.displayAuctionId;
          else {
            const { expiresAt, ...user } = who;
            socket.data.user = user;
            // Re-check the account when the access token runs out: the client refreshes and
            // reconnects, which fails for a deactivated user (their refresh tokens are revoked).
            const timer = setTimeout(() => {
              socket.emit('session_expired');
              socket.disconnect(true);
            }, Math.max(0, expiresAt - Date.now()));
            timer.unref();
            socket.once('disconnect', () => clearTimeout(timer));
          }
          next();
        },
        () => next(Object.assign(new Error('UNAUTHENTICATED'), { data: { message: 'Sign in again to follow the auction' } })),
      );
    });
  }

  /** A signed-in user (access token) or a big screen (display link token, read-only, one auction). */
  private async authenticate(socket: Socket): Promise<(AuthUser & { expiresAt: number }) | { displayAuctionId: string }> {
    const auth = socket.handshake.auth as { token?: unknown; displayToken?: unknown } | undefined;
    if (typeof auth?.displayToken === 'string' && DISPLAY_TOKEN.test(auth.displayToken)) {
      const auction = await this.prisma.auction.findUnique({ where: { displayToken: auth.displayToken }, select: { id: true } });
      if (!auction) throw new Error('unknown display link');
      return { displayAuctionId: auction.id };
    }
    const token = auth?.token;
    if (typeof token !== 'string') throw new Error('missing token');
    const { sub, exp } = await this.jwt.verifyAsync<{ sub: string; exp: number }>(token, { secret: env().jwtAccessSecret });
    const user = await this.prisma.user.findUnique({ where: { id: sub } });
    if (!user?.isActive) throw new Error('inactive');
    return { id: user.id, email: user.email, name: user.name, role: user.role, expiresAt: exp * 1000 };
  }

  @SubscribeMessage('join')
  async join(@ConnectedSocket() socket: Socket, @MessageBody() body: { auctionId?: unknown }): Promise<Ack> {
    const user = socket.data.user as AuthUser | undefined;
    const display = socket.data.displayAuctionId as string | undefined;
    const auctionId = body?.auctionId;
    if (display) {
      if (auctionId !== display) return { ok: false, error: { code: 'FORBIDDEN', message: 'This screen shows another auction' } };
      await socket.join(room(display));
      return { ok: true, data: await this.state.snapshot(display) };
    }
    if (!user) return { ok: false, error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } };
    if (typeof auctionId !== 'string' || !UUID.test(auctionId)) {
      return { ok: false, error: { code: 'VALIDATION_FAILED', message: 'auctionId must be a UUID' } };
    }
    try {
      await this.access.assertCanView(user, auctionId);
    } catch {
      return { ok: false, error: { code: 'FORBIDDEN', message: 'You cannot follow this auction' } };
    }
    for (const r of socket.rooms) if (r !== socket.id) await socket.leave(r);
    await socket.join(room(auctionId));
    return { ok: true, data: await this.state.snapshot(auctionId) };
  }

  /** Disconnects big screens of an auction, e.g. after its display link was changed or removed. */
  async dropDisplays(auctionId: string) {
    for (const s of await this.server.in(room(auctionId)).fetchSockets()) {
      if (s.data.displayAuctionId) s.disconnect(true);
    }
  }

  /** Sends the latest snapshot to everyone following the auction. Never throws. */
  async broadcast(auctionId: string) {
    try {
      this.server.to(room(auctionId)).emit('state', await this.state.snapshot(auctionId));
    } catch (e) {
      this.logger.error(`broadcast failed for ${auctionId}: ${(e as Error).message}`);
    }
  }
}
