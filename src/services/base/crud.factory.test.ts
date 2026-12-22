import { describe, it, expect, mock } from 'bun:test';
import { createCrudService } from './crud.factory';

const mockRow = { id: '1', workspace_id: 'ws-1', name: 'Test' };

function makeDb() {
  return {
    query: {
      things: {
        findFirst: mock(() => Promise.resolve(mockRow)),
      },
    },
  };
}

function makeConfig(db: ReturnType<typeof makeDb>) {
  return {
    getQuery: () => db.query.things,
    getId: () => ({ name: 'id' }) as any,
    getWorkspaceId: () => ({ name: 'workspace_id' }) as any,
  };
}

describe('createCrudService', () => {
  it('findById calls findFirst with id and workspaceId', async () => {
    const db = makeDb();
    const crud = createCrudService(makeConfig(db));
    const result = await crud.findById('1', 'ws-1');
    expect(result).toEqual(mockRow);
    expect(db.query.things.findFirst).toHaveBeenCalledTimes(1);
  });
});
