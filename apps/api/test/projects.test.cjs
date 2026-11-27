const assert = require('node:assert/strict');
const { test } = require('node:test');
const { BadRequestException } = require('@nestjs/common');
const { ProjectsController } = require('../dist/projects.js');

test('rejects file paths that escape the project directory', async () => {
  const controller = new ProjectsController({
    project: { findFirst: async () => ({ id: 'project-1' }) },
    projectFile: { upsert: async () => { throw new Error('must not save'); } },
  });

  await assert.rejects(
    controller.saveFile({ userId: 'user-1' }, 'project-1', { path: '../secrets.txt', content: '' }),
    BadRequestException,
  );
});

test('normalizes Windows separators before persisting a relative file path', async () => {
  let saved;
  const controller = new ProjectsController({
    project: { findFirst: async () => ({ id: 'project-1' }) },
    projectFile: {
      upsert: async (input) => {
        saved = input;
        return { id: 'file-1', path: input.create.path, updatedAt: new Date() };
      },
    },
  });

  await controller.saveFile(
    { userId: 'user-1' },
    'project-1',
    { path: 'src\\index.ts', content: 'export {};' },
  );
  assert.equal(saved.where.projectId_path.path, 'src/index.ts');
});
