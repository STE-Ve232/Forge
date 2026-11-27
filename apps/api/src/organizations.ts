import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth';
import { PrismaService } from './prisma.service';

export class CreateOrganizationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;
}

export class UpdateMemberDto {
  @IsString()
  @IsIn(['owner', 'admin', 'member', 'viewer'])
  role!: 'owner' | 'admin' | 'member' | 'viewer';
}

@Controller('organizations')
@UseGuards(AuthGuard)
export class OrganizationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Req() request: AuthenticatedRequest) {
    return this.prisma.organization.findMany({
      where: { members: { some: { userId: request.userId } } },
      include: { members: { select: { role: true, userId: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Post()
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateOrganizationDto) {
    const name = body.name.trim();
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
    const slug = `${base || 'organization'}-${Date.now().toString(36)}`;
    const organization = await this.prisma.organization.create({
      data: {
        name,
        slug,
        members: {
          create: { userId: request.userId, role: 'owner' },
        },
      },
      include: { members: true },
    });
    await this.audit(request.userId, organization.id, 'organization.created', 'organization', organization.id);
    return organization;
  }

  @Get(':organizationId/members')
  async members(@Req() request: AuthenticatedRequest, @Param('organizationId') organizationId: string) {
    await this.requireRole(organizationId, request.userId, ['owner', 'admin', 'member', 'viewer']);
    return this.prisma.organizationMember.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });
  }

  @Put(':organizationId/members/:memberId')
  async updateMember(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
    @Param('memberId') memberId: string,
    @Body() body: UpdateMemberDto,
  ) {
    await this.requireRole(organizationId, request.userId, ['owner', 'admin']);
    const target = await this.prisma.organizationMember.findUnique({ where: { id: memberId } });
    if (!target || target.organizationId !== organizationId) throw new BadRequestException('Membership not found');
    if (target.userId === request.userId && body.role !== 'owner') {
      throw new BadRequestException('An owner cannot demote their own membership');
    }
    const updated = await this.prisma.organizationMember.update({
      where: { id: memberId },
      data: { role: body.role },
    });
    await this.audit(request.userId, organizationId, 'organization_member.updated', 'organization_member', memberId);
    return updated;
  }

  @Get(':organizationId/audit')
  async auditLogs(@Req() request: AuthenticatedRequest, @Param('organizationId') organizationId: string) {
    await this.requireRole(organizationId, request.userId, ['owner', 'admin']);
    return this.prisma.auditLog.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  private async requireRole(
    organizationId: string,
    userId: string,
    allowed: Array<'owner' | 'admin' | 'member' | 'viewer'>,
  ): Promise<void> {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
    });
    if (!membership || !allowed.includes(membership.role as 'owner' | 'admin' | 'member' | 'viewer')) {
      throw new BadRequestException('Insufficient organization permissions');
    }
  }

  private async audit(actorUserId: string, organizationId: string, action: string, targetType: string, targetId: string) {
    await this.prisma.auditLog.create({
      data: { actorUserId, organizationId, action, targetType, targetId },
    });
  }
}
