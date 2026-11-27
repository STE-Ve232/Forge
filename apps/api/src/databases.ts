import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth';
import { PrismaService } from './prisma.service';

export class SqlQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50_000)
  sql!: string;

  @IsString()
  @MaxLength(200)
  projectId?: string;
}

function serialize(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return Array.from(value);
  if (value instanceof Date) return value.toISOString();
  return value;
}

@Controller('databases')
@UseGuards(AuthGuard)
export class DatabasesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('status')
  status() {
    const url = process.env.DATABASE_URL ?? '';
    return {
      provider: url.startsWith('file:') ? 'sqlite' : url.startsWith('postgresql') ? 'postgresql' : 'unconfigured',
      readOnlyStudio: true,
      sqlEnabled: Boolean(url),
    };
  }

  @Get('tables')
  async tables() {
    const provider = (process.env.DATABASE_URL ?? '').startsWith('file:')
      ? 'sqlite'
      : (process.env.DATABASE_URL ?? '').startsWith('postgresql')
        ? 'postgresql'
        : null;
    if (provider === 'sqlite') {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ name: string }>>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      return rows.map((row) => ({ name: row.name, provider }));
    }
    if (provider === 'postgresql') {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
      );
      return rows.map((row) => ({ name: row.table_name, provider }));
    }
    return [];
  }

  @Post('query')
  async query(@Req() request: AuthenticatedRequest, @Body() body: SqlQueryDto) {
    void request;
    const sql = body.sql.trim();
    if (!sql) throw new BadRequestException('SQL cannot be blank');
    const operation = sql.split(/\s/, 1)[0]?.toUpperCase();
    if (!['SELECT', 'WITH', 'PRAGMA', 'EXPLAIN'].includes(operation)) {
      throw new BadRequestException('Read-only mode allows SELECT, WITH, PRAGMA, and EXPLAIN queries only');
    }
    if (/\b(INSERT|UPDATE|DELETE|REPLACE|MERGE|DROP|ALTER|CREATE|TRUNCATE|ATTACH|DETACH|VACUUM)\b/i.test(sql)) {
      throw new BadRequestException('Write operations are not allowed in the read-only SQL studio');
    }

    const rows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(sql).catch((error: Error) => {
      throw new BadRequestException(error.message);
    });
    return {
      rowCount: rows.length,
      rows: rows.map((row) => Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, serialize(value)]),
      )),
    };
  }
}
