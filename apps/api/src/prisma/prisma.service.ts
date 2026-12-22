import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import type { AuthUser } from '../common/auth/types.js';

export type Tx = Prisma.TransactionClient;

/**
 * Database access. The API connects as the restricted `app_user` role (no DDL, cannot
 * bypass Row-Level Security). Owner-private tables added in later phases (bids, purse
 * ledger, payments) get RLS policies keyed on app.user_id / app.user_role.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: env().databaseUrl }),
      // Secrets never leave the database unless a query asks for them by name.
      omit: { auction: { displayToken: true }, owner: { viewToken: true } },
    });
  }

  /**
   * Runs `fn` in a transaction that carries the caller's identity, so Row-Level Security
   * policies (app_current_user / app_current_role) apply to every statement in it.
   */
  withUser<T>(user: Pick<AuthUser, 'id' | 'role'>, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${user.id}, true), set_config('app.user_role', ${user.role}, true)`;
      return fn(tx);
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
