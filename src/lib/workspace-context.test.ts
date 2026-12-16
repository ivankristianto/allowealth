import { expect, mock, test } from 'bun:test';
import type { IDatabase } from '@/db';
import { findWorkspace, forgetWorkspace, withWorkspaceContext } from './workspace-context';

function fixture(name: string) {
  const findFirst = mock(async () => ({ name }));
  const db = { query: { workspaces: { findFirst } } } as unknown as IDatabase;
  return { db, findFirst };
}

test('workspace reads coalesce only within a request, workspace and database', async () => {
  const one = fixture('One');
  const two = fixture('Two');

  await Promise.all([
    withWorkspaceContext(async () => {
      const results = await Promise.all([
        findWorkspace(one.db, 'workspace-1'),
        findWorkspace(one.db, 'workspace-1'),
        findWorkspace(one.db, 'workspace-2'),
        findWorkspace(two.db, 'workspace-1'),
      ]);
      expect(results.map((workspace) => workspace?.name)).toEqual(['One', 'One', 'One', 'Two']);
      expect(results[0]).toBe(results[1]);
      expect(results[0]).not.toBe(results[2]);
    }),
    withWorkspaceContext(async () => {
      await findWorkspace(one.db, 'workspace-1');
    }),
  ]);

  expect(one.findFirst).toHaveBeenCalledTimes(3);
  expect(two.findFirst).toHaveBeenCalledTimes(1);

  await Promise.all([findWorkspace(one.db, 'workspace-1'), findWorkspace(one.db, 'workspace-1')]);
  expect(one.findFirst).toHaveBeenCalledTimes(5);
});

test('an invalidated workspace is reloaded within its request', async () => {
  const workspace = fixture('Original');
  await withWorkspaceContext(async () => {
    expect((await findWorkspace(workspace.db, 'workspace-1'))?.name).toBe('Original');
    workspace.findFirst.mockResolvedValueOnce({ name: 'Updated' });
    forgetWorkspace(workspace.db, 'workspace-1');
    expect((await findWorkspace(workspace.db, 'workspace-1'))?.name).toBe('Updated');
  });
});
