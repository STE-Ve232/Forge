import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { AuthGuard, AuthenticatedRequest } from './auth';
import { PrismaService } from './prisma.service';

const execFileAsync = promisify(execFile);

@Controller('deployments')
export class DeploymentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async dockerStatus() {
    try {
      const { stdout } = await execFileAsync('docker', ['version', '--format', '{{json .}}'], { timeout: 5_000 });
      return { configured: true, dockerAvailable: true, details: stdout.trim() };
    } catch {
      return { configured: false, dockerAvailable: false, details: 'Docker is not available on the API host.' };
    }
  }

  @Get('projects/:projectId')
  @UseGuards(AuthGuard)
  async list(@Req() request: AuthenticatedRequest, @Param('projectId') projectId: string) {
    await this.assertOwned(projectId, request.userId);
    return this.prisma.deployment.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('projects/:projectId/deploy')
  @UseGuards(AuthGuard)
  async deploy(@Req() request: AuthenticatedRequest, @Param('projectId') projectId: string) {
    await this.assertOwned(projectId, request.userId);
    try {
      await execFileAsync('docker', ['version'], { timeout: 5_000 });
    } catch {
      throw new HttpException('Docker is not available on the API host.', HttpStatus.SERVICE_UNAVAILABLE);
    }

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { files: true },
    });
    if (!project) throw new BadRequestException('Project not found');

    const root = await mkdtemp(join(tmpdir(), 'forge-deploy-'));
    try {
      for (const file of project.files) {
        const destination = join(root, ...file.path.split('/'));
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, file.content, 'utf8');
      }

      const imageTag = `forge/${project.id.toLowerCase()}:deployment-${Date.now()}`;
      const build = await execFileAsync(
        'docker',
        ['build', '--tag', imageTag, '--file', 'Dockerfile', root],
        { timeout: 900_000, maxBuffer: 10 * 1024 * 1024 },
      ).catch((error: Error & { stderr?: string }) => {
        throw new BadRequestException(error.stderr || error.message);
      });

      await execFileAsync(
        'docker',
        ['run', '--detach', '--name', `forge-${project.id}-${Date.now()}`, imageTag],
        { timeout: 30_000 },
      );

      return this.prisma.deployment.create({
        data: {
          projectId,
          status: 'running',
          imageTag,
          logs: build.stdout || build.stderr || '',
        },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  @Post(':deploymentId/stop')
  @UseGuards(AuthGuard)
  async stop(@Req() request: AuthenticatedRequest, @Param('deploymentId') deploymentId: string) {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { project: { select: { ownerId: true } } },
    });
    if (!deployment || deployment.project.ownerId !== request.userId) {
      throw new BadRequestException('Deployment not found');
    }

    if (!deployment.imageTag) throw new BadRequestException('Deployment has no container reference');
    const containers = await execFileAsync(
      'docker',
      ['ps', '--quiet', '--filter', `ancestor=${deployment.imageTag}`],
      { timeout: 10_000 },
    ).catch(() => ({ stdout: '' }));
    for (const containerId of containers.stdout.trim().split(/\s+/).filter(Boolean)) {
      await execFileAsync('docker', ['stop', containerId], { timeout: 30_000 }).catch(() => undefined);
    }
    return this.prisma.deployment.update({
      where: { id: deploymentId },
      data: { status: 'stopped' },
    });
  }

  private async assertOwned(projectId: string, userId: string): Promise<void> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ownerId: userId },
      select: { id: true },
    });
    if (!project) throw new BadRequestException('Project not found');
  }
}
