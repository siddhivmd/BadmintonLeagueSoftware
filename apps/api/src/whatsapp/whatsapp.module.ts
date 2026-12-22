import { Global, Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { WhatsAppController, WhatsAppWebhookController } from './whatsapp.controller.js';
import { WhatsAppService } from './whatsapp.service.js';

@Global()
@Module({ imports: [AuctionsModule], controllers: [WhatsAppController, WhatsAppWebhookController], providers: [WhatsAppService], exports: [WhatsAppService] })
export class WhatsAppModule {}
