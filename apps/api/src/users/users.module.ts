import { Global, Module } from '@nestjs/common';
import { AccountsService } from './accounts.service.js';
import { UsersController } from './users.controller.js';

@Global()
@Module({ controllers: [UsersController], providers: [AccountsService], exports: [AccountsService] })
export class UsersModule {}
