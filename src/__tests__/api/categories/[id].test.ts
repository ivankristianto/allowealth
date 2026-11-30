import { afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { CATEGORY_COLOR_KEYS } from '@/lib/category-colors';
import { CATEGORY_ICON_KEYS } from '@/lib/utils/supportedCategoryIcons';
import { categoryService } from '@/services';

let PUT: any;

const originalUpdate = categoryService.update;
const originalExistsByName = categoryService.existsByName;

function createApiContext(method: 'PUT', body?: unknown) {
  return {
    request: new Request('http://localhost/api/categories/cat-1', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    url: new URL('http://localhost/api/categories/cat-1'),
    params: { id: 'cat-1' },
    locals: {
      user: { id: 'user-1', workspaceId: 'ws-1', role: 'admin' },
      perf: undefined,
    },
  } as any;
}

describe('/api/categories/[id] income_source_type contract', () => {
  beforeAll(async () => {
    ({ PUT } = await import('@/pages/api/categories/[id]'));
  });

  afterEach(() => {
    categoryService.update = originalUpdate;
    categoryService.existsByName = originalExistsByName;
  });

  it('updates income_source_type on existing income categories', async () => {
    categoryService.update = mock(async (_id: string, _ws: string, input: any) => ({
      id: 'cat-1',
      name: 'Salary',
      type: 'income',
      ...input,
      income_source_type: input.income_source_type ?? 'other',
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;

    const response = await PUT(
      createApiContext('PUT', {
        income_source_type: 'passive',
      })
    );

    expect(response.status).toBe(200);
    const callArgs = (categoryService.update as any).mock.calls[0];
    expect(callArgs[0]).toBe('cat-1');
    expect(callArgs[1]).toBe('ws-1');
    expect(callArgs[2].income_source_type).toBe('passive');
  });
});

describe('/api/categories/[id] color validation', () => {
  beforeAll(async () => {
    ({ PUT } = await import('@/pages/api/categories/[id]'));
  });

  afterEach(() => {
    categoryService.update = originalUpdate;
    categoryService.existsByName = originalExistsByName;
  });

  function mockUpdate() {
    categoryService.update = mock(async (_id: string, _ws: string, input: any) => ({
      id: 'cat-1',
      name: 'Groceries',
      type: 'expense',
      color: 'bg-info',
      ...input,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;
  }

  for (const color of CATEGORY_COLOR_KEYS) {
    it(`passes ${color} through to the service`, async () => {
      mockUpdate();

      const response = await PUT(createApiContext('PUT', { color }));

      expect(response.status).toBe(200);
      expect((categoryService.update as any).mock.calls[0][2].color).toBe(color);
      const body = await response.json();
      expect(body.data.color).toBe(color);
    });
  }

  it('rejects an unknown color with a validation error and skips the update', async () => {
    mockUpdate();

    const response = await PUT(createApiContext('PUT', { color: '#15803d' }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
    expect(body.error.details[0]).toMatchObject({
      path: ['color'],
      message: `Color must be one of: ${CATEGORY_COLOR_KEYS.join(', ')}`,
    });
    expect((categoryService.update as any).mock.calls).toHaveLength(0);
  });

  it('rejects an empty color with a validation error and skips the update', async () => {
    mockUpdate();

    const response = await PUT(createApiContext('PUT', { color: '' }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
    expect(body.error.details[0]).toMatchObject({ path: ['color'], message: 'Color is required' });
    expect((categoryService.update as any).mock.calls).toHaveLength(0);
  });

  it('rejects a non-string color', async () => {
    mockUpdate();

    const response = await PUT(createApiContext('PUT', { color: 42 }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details[0].path).toEqual(['color']);
    expect((categoryService.update as any).mock.calls).toHaveLength(0);
  });

  it('leaves color out of the update when the body omits it', async () => {
    mockUpdate();
    categoryService.existsByName = mock(async () => false) as any;

    const response = await PUT(createApiContext('PUT', { name: 'Groceries' }));

    expect(response.status).toBe(200);
    const input = (categoryService.update as any).mock.calls[0][2];
    expect(input.name).toBe('Groceries');
    expect('color' in input).toBe(false);
  });
});

describe('/api/categories/[id] icon validation', () => {
  beforeAll(async () => {
    ({ PUT } = await import('@/pages/api/categories/[id]'));
  });

  afterEach(() => {
    categoryService.update = originalUpdate;
    categoryService.existsByName = originalExistsByName;
  });

  function mockUpdate() {
    categoryService.update = mock(async (_id: string, _ws: string, input: any) => ({
      id: 'cat-1',
      name: 'Groceries',
      type: 'expense',
      icon: 'tag',
      ...input,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;
  }

  async function expectRejected(icon: unknown, message?: string) {
    mockUpdate();

    const response = await PUT(createApiContext('PUT', { icon }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
    expect(body.error.details[0].path).toEqual(['icon']);
    if (message) expect(body.error.details[0].message).toBe(message);
    expect((categoryService.update as any).mock.calls).toHaveLength(0);
  }

  for (const icon of CATEGORY_ICON_KEYS) {
    it(`passes ${icon} through to the service`, async () => {
      mockUpdate();

      const response = await PUT(createApiContext('PUT', { icon }));

      expect(response.status).toBe(200);
      expect((categoryService.update as any).mock.calls[0][2].icon).toBe(icon);
    });
  }

  it('rejects an unknown icon', async () => {
    await expectRejected('chart-column', `Icon must be one of: ${CATEGORY_ICON_KEYS.join(', ')}`);
  });

  it('rejects an empty icon', async () => {
    await expectRejected('', 'Icon is required');
  });

  it('rejects a non-string icon', async () => {
    await expectRejected(42);
  });

  it('leaves icon out of the update when the body omits it', async () => {
    mockUpdate();
    categoryService.existsByName = mock(async () => false) as any;

    const response = await PUT(createApiContext('PUT', { name: 'Groceries' }));

    expect(response.status).toBe(200);
    expect('icon' in (categoryService.update as any).mock.calls[0][2]).toBe(false);
  });
});
