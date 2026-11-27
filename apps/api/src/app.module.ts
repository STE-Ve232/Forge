import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AiController } from './ai';
import { AuthController, AuthGuard } from './auth';
import { HealthController } from './health';
import { DeploymentsController } from './deployments';
import { DatabasesController } from './databases';
import { BillingController } from './billing';
import { OrganizationsController } from './organizations';
import { PrismaService } from './prisma.service';
import { ProjectsController } from './projects';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '../.env' }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
  ],
  controllers: [AuthController, ProjectsController, AiController, HealthController, DeploymentsController, DatabasesController, BillingController, OrganizationsController],
  providers: [PrismaService, AuthGuard, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
