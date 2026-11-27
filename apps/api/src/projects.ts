import {
  Body,
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth';
import { PrismaService } from './prisma.service';

export class CreateProjectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;
}

export class SaveFileDto {
  @IsString()
  @MaxLength(200)
  path!: string;

  @IsString()
  @MaxLength(500_000)
  content!: string;
}

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.prisma.project.findMany({
      where: { ownerId: request.userId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, createdAt: true, updatedAt: true },
    });
  }

  @Post()
  async create(@Req() request: AuthenticatedRequest, @Body() body: CreateProjectDto) {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('Project name cannot be blank');
    return this.prisma.$transaction(async (transaction) => {
      const project = await transaction.project.create({
        data: { ownerId: request.userId, name },
      });
      await transaction.projectFile.create({
        data: {
          projectId: project.id,
          path: 'README.md',
          content: `# ${project.name}\n\nYour project workspace is ready.\n`,
        },
      });
      return project;
    });
  }

  @Get(':projectId/files')
  async files(@Req() request: AuthenticatedRequest, @Param('projectId') projectId: string) {
    await this.assertOwned(projectId, request.userId);
    return this.prisma.projectFile.findMany({
      where: { projectId },
      orderBy: { path: 'asc' },
      select: { id: true, path: true, content: true, updatedAt: true },
    });
  }

  @Put(':projectId/files')
  async saveFile(
    @Req() request: AuthenticatedRequest,
    @Param('projectId') projectId: string,
    @Body() body: SaveFileDto,
  ) {
    await this.assertOwned(projectId, request.userId);
    const path = body.path.replace(/\\/g, '/').trim();
    if (
      !path ||
      path.length > 200 ||
      path.startsWith('/') ||
      /[\u0000-\u001f\u007f]/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    ) {
      throw new BadRequestException('File path must be a relative project path');
    }
    return this.prisma.projectFile.upsert({
      where: { projectId_path: { projectId, path } },
      create: { projectId, path, content: body.content },
      update: { content: body.content },
      select: { id: true, path: true, updatedAt: true },
    });
  }

  private async assertOwned(projectId: string, userId: string): Promise<void> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId: userId },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Project not found');
  }
}
