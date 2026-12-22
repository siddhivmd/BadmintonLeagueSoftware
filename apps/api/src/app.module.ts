import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { env } from './config/env.js';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard.js';
import { UserThrottlerGuard } from './common/http/user-throttler.guard.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { MailModule } from './mail/mail.service.js';
import { StorageModule } from './storage/storage.service.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { AuctionsModule } from './auctions/auctions.module.js';
import { OwnersModule } from './owners/owners.module.js';
import { PlayersModule } from './players/players.module.js';
import { LiveModule } from './live/live.module.js';
import { PairsModule } from './pairs/pairs.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PrizesModule } from './prizes/prizes.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { WhatsAppModule } from './whatsapp/whatsapp.module.js';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [
    // Tests hammer auth endpoints from one IP, so limits are relaxed there.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: env().isTest ? 10_000 : 300 }]),
    PrismaModule,
    MailModule,
    StorageModule,
    AuditModule,
    AuthModule,
    UsersModule,
    AuctionsModule,
    OwnersModule,
    PlayersModule,
    LiveModule,
    PairsModule,
    PaymentsModule,
    PrizesModule,
    ReportsModule,
    WhatsAppModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: authenticate first so the throttler can key on the user.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
  ],
})
export class AppModule {}
