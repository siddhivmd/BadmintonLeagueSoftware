import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DisplayController } from './display.controller.js';
import { LiveController } from './live.controller.js';
import { LiveGateway } from './live.gateway.js';
import { LiveStateService } from './live-state.service.js';
import { LiveService } from './live.service.js';
import { TeamLinkController } from './team-link.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [LiveController, DisplayController, TeamLinkController],
  providers: [LiveService, LiveStateService, LiveGateway],
})
export class LiveModule {}
