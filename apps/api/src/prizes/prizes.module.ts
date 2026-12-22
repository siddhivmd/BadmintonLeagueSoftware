import { Module } from '@nestjs/common';
import { PrizesController } from './prizes.controller.js';
import { PrizesService } from './prizes.service.js';

@Module({ controllers: [PrizesController], providers: [PrizesService] })
export class PrizesModule {}
