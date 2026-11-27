import {
  Body,
  BadRequestException,
  CanActivate,
  ConflictException,
  Controller,
  Get,
  ExecutionContext,
  Injectable,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

export class CredentialsDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(72)
  password!: string;
}

export interface AuthenticatedRequest extends Request {
  userId: string;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookieHeader = request.headers.cookie ?? '';
    const sessionCookie = cookieHeader.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('forge_session='));
    const cookieToken = sessionCookie?.slice('forge_session='.length);
    const [scheme, bearerToken] = (request.headers.authorization ?? '').split(' ');
    const token = (scheme === 'Bearer' ? bearerToken : undefined) ?? cookieToken;
    if (!token) throw new UnauthorizedException('Authentication required');

    const secret = process.env.JWT_SECRET;
    if (!secret) throw new UnauthorizedException('Authentication is not configured');
    const parts = token.split('.');
    if (parts.length !== 3) throw new UnauthorizedException('Invalid session');

    const [encodedHeader, encodedPayload, signature] = parts;
    const expected = createHmac('sha256', secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64url');
    const expectedBuffer = Buffer.from(expected);
    const suppliedBuffer = Buffer.from(signature);
    if (
      expectedBuffer.length !== suppliedBuffer.length ||
      !timingSafeEqual(expectedBuffer, suppliedBuffer)
    ) {
      throw new UnauthorizedException('Invalid session');
    }

    let payload: { sub?: string; exp?: number };
    try {
      payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException('Invalid session');
    }
    if (!payload.sub || !payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Session expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true } });
    if (!user) throw new UnauthorizedException('Session expired');
    request.userId = user.id;
    return true;
  }
}

function issueToken(userId: string, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 60 * 60 }),
  ).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('capabilities')
  capabilities() {
    return {
      password: true,
      google: Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET),
      github: Boolean(process.env.GITHUB_OAUTH_CLIENT_ID && process.env.GITHUB_OAUTH_CLIENT_SECRET),
      microsoft: Boolean(process.env.MICROSOFT_OAUTH_CLIENT_ID && process.env.MICROSOFT_OAUTH_CLIENT_SECRET),
      apple: Boolean(process.env.APPLE_OAUTH_CLIENT_ID && process.env.APPLE_OAUTH_PRIVATE_KEY),
      otp: false,
      passkeys: false,
    };
  }

  @Post('register')
  async register(@Body() body: CredentialsDto, @Res({ passthrough: true }) response: Response) {
    this.validatePasswordLength(body.password);
    const email = body.email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (exists) throw new ConflictException('An account with this email already exists');
    return this.createSession(email, body.password, response);
  }

  @Post('login')
  async login(@Body() body: CredentialsDto, @Res({ passthrough: true }) response: Response) {
    this.validatePasswordLength(body.password);
    const user = await this.prisma.user.findUnique({ where: { email: body.email.trim().toLowerCase() } });
    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      select: { organizationId: true },
    });
    if (!membership) {
      const base = user.email.split('@')[0].replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50) || 'personal';
      await this.prisma.organization.create({
        data: {
          name: `${user.email.split('@')[0]} workspace`,
          slug: `${base}-${user.id.slice(-8).toLowerCase()}`,
          members: { create: { userId: user.id, role: 'owner' } },
        },
      });
    }
    return this.sessionResponse(user.id, user.email, response);
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie('forge_session', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' });
    return { success: true };
  }

  private async createSession(email: string, password: string, response: Response) {
    let user;
    try {
      user = await this.prisma.$transaction(async (transaction) => {
        const createdUser = await transaction.user.create({
          data: { email, passwordHash: await bcrypt.hash(password, 12) },
          select: { id: true, email: true },
        });
        const base = email.split('@')[0].replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50) || 'personal';
        await transaction.organization.create({
          data: {
            name: `${createdUser.email.split('@')[0]} workspace`,
            slug: `${base}-${createdUser.id.slice(-8).toLowerCase()}`,
            members: { create: { userId: createdUser.id, role: 'owner' } },
          },
        });
        return createdUser;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
    return this.sessionResponse(user.id, user.email, response);
  }

  private sessionResponse(id: string, email: string, response: Response) {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be configured with at least 32 characters');
    }
    response.cookie('forge_session', issueToken(id, secret), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 60 * 60 * 1000,
    });
    return { user: { id, email } };
  }

  private validatePasswordLength(password: string): void {
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new BadRequestException('Password must be no more than 72 UTF-8 bytes');
    }
  }

  @Post('me')
  @UseGuards(AuthGuard)
  async me(@Req() request: AuthenticatedRequest) {
    const user = await this.prisma.user.findUnique({
      where: { id: request.userId },
      select: { id: true, email: true, createdAt: true },
    });
    if (!user) throw new UnauthorizedException('Session expired');
    return user;
  }
}
