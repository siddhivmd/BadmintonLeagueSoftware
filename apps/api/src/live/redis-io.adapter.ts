import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Lets several API instances share Socket.IO rooms: a broadcast from one instance reaches
 * clients connected to any other. Clients use the websocket transport only, so no sticky
 * sessions are needed at the load balancer.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly log = new Logger('RedisIoAdapter');
  private adapter?: ReturnType<typeof createAdapter>;
  // The redis client's generic types do not line up with the adapter's declared ones; both are the official clients.
  private clients: { quit(): Promise<unknown> }[] = [];

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connect(url: string) {
    const pub = createClient({ url });
    const sub = pub.duplicate();
    for (const c of [pub, sub]) c.on('error', (e: Error) => this.log.error(`Redis: ${e.message}`));
    await Promise.all([pub.connect(), sub.connect()]);
    this.clients = [pub, sub];
    this.adapter = createAdapter(pub as never, sub as never);
    this.log.log('Socket.IO is using Redis');
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }

  override async dispose() {
    await super.dispose?.();
    await Promise.all(this.clients.map((c) => c.quit().catch(() => undefined)));
  }
}
