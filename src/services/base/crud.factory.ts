import { eq, and } from 'drizzle-orm';

export interface CrudConfig {
  getQuery: () => {
    findFirst: (config?: any) => Promise<any>;
  };
  getId: () => any;
  getWorkspaceId: () => any;
}

export function createCrudService<T>(config: CrudConfig) {
  return {
    async findById(id: string, workspaceId: string): Promise<T | null> {
      const result = await config.getQuery().findFirst({
        where: and(eq(config.getId(), id), eq(config.getWorkspaceId(), workspaceId)),
      });
      return result ?? null;
    },
  };
}
