import { afterEach, beforeAll, describe, expect, it, mock } from 'bun:test';
import { CATEGORY_COLOR_KEYS, DEFAULT_CATEGORY_COLOR } from '@/lib/category-colors';
import { CATEGORY_ICON_KEYS } from '@/lib/utils/supportedCategoryIcons';
import { categoryService } from '@/services';

let POST: any;

// Store originals
const originalCreate = categoryService.create;
const originalFindAll = categoryService.findAll;
const originalExistsByName = categoryService.existsByName;

function createApiContext(method: 'GET' | 'POST', body?: unknown) {
  return {
    request: new Request('http://localhost/api/categories', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    url: new URL('http://localhost/api/categories'),
    locals: {
      user: { id: 'user-1', workspaceId: 'ws-1', role: 'admin' },
      perf: undefined,
    },
  } as any;
}

describe('/api/categories income_source_type contract', () => {
  beforeAll(async () => {
    ({ POST } = await import('@/pages/api/categories/index'));
  });

  afterEach(() => {
    categoryService.create = originalCreate;
    categoryService.findAll = originalFindAll;
    categoryService.existsByName = originalExistsByName;
  });

  it('creates income categories with income_source_type', async () => {
    categoryService.existsByName = mock(async () => false) as any;
    categoryService.create = mock(async (input: any) => ({
      id: 'cat-new',
      ...input,
      income_source_type: input.income_source_type ?? 'other',
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;

    const response = await POST(
      createApiContext('POST', {
        name: 'Salary',
        type: 'income',
        income_source_type: 'active',
        description: 'Main salary',
        icon: 'banknote',
        color: 'bg-success',
      })
    );

    const payload = await response.json();

    expect(response.status).toBe(201);
    const callArgs = (categoryService.create as any).mock.calls[0][0];
    expect(callArgs.income_source_type).toBe('active');
    expect(payload.data.income_source_type).toBe('active');
  });

  it('defaults income_source_type to other for expense categories', async () => {
    categoryService.existsByName = mock(async () => false) as any;
    categoryService.create = mock(async (input: any) => ({
      id: 'cat-exp',
      ...input,
      income_source_type: input.income_source_type ?? 'other',
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;

    const response = await POST(
      createApiContext('POST', {
        name: 'Food',
        type: 'expense',
        icon: 'shopping-basket',
        color: 'bg-info',
      })
    );

    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(payload.data.income_source_type).toBe('other');
  });
});

describe('/api/categories color validation', () => {
  beforeAll(async () => {
    ({ POST } = await import('@/pages/api/categories/index'));
  });

  afterEach(() => {
    categoryService.create = originalCreate;
    categoryService.existsByName = originalExistsByName;
  });

  function mockCreate() {
    categoryService.existsByName = mock(async () => false) as any;
    categoryService.create = mock(async (input: any) => ({
      id: 'cat-new',
      ...input,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;
  }

  async function expectRejected(color: unknown, message?: string) {
    mockCreate();

    const response = await POST(createApiContext('POST', { name: 'Food', type: 'expense', color }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
    expect(body.error.details[0].path).toEqual(['color']);
    if (message) expect(body.error.details[0].message).toBe(message);
    expect((categoryService.create as any).mock.calls).toHaveLength(0);
  }

  for (const color of CATEGORY_COLOR_KEYS) {
    it(`creates a category with ${color}`, async () => {
      mockCreate();

      const response = await POST(
        createApiContext('POST', { name: 'Food', type: 'expense', color })
      );

      expect(response.status).toBe(201);
      expect((categoryService.create as any).mock.calls[0][0].color).toBe(color);
    });
  }

  it('uses the default colour when the body omits it', async () => {
    mockCreate();

    const response = await POST(createApiContext('POST', { name: 'Food', type: 'expense' }));

    expect(response.status).toBe(201);
    expect((categoryService.create as any).mock.calls[0][0].color).toBe(DEFAULT_CATEGORY_COLOR);
  });

  it('rejects an unknown colour', async () => {
    await expectRejected('bg-slate-500', `Color must be one of: ${CATEGORY_COLOR_KEYS.join(', ')}`);
  });

  it('rejects an empty colour', async () => {
    await expectRejected('', 'Color is required');
  });

  it('rejects a non-string colour', async () => {
    await expectRejected(42);
  });
});

describe('/api/categories icon validation', () => {
  beforeAll(async () => {
    ({ POST } = await import('@/pages/api/categories/index'));
  });

  afterEach(() => {
    categoryService.create = originalCreate;
    categoryService.existsByName = originalExistsByName;
  });

  function mockCreate() {
    categoryService.existsByName = mock(async () => false) as any;
    categoryService.create = mock(async (input: any) => ({
      id: 'cat-new',
      ...input,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    })) as any;
  }

  async function expectRejected(icon: unknown, message?: string) {
    mockCreate();

    const response = await POST(createApiContext('POST', { name: 'Food', type: 'expense', icon }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toHaveLength(1);
    expect(body.error.details[0].path).toEqual(['icon']);
    if (message) expect(body.error.details[0].message).toBe(message);
    expect((categoryService.create as any).mock.calls).toHaveLength(0);
  }

  for (const icon of CATEGORY_ICON_KEYS) {
    it(`creates a category with ${icon}`, async () => {
      mockCreate();

      const response = await POST(
        createApiContext('POST', { name: 'Food', type: 'expense', icon })
      );

      expect(response.status).toBe(201);
      expect((categoryService.create as any).mock.calls[0][0].icon).toBe(icon);
    });
  }

  it('uses the default icon when the body omits it', async () => {
    mockCreate();

    const response = await POST(createApiContext('POST', { name: 'Food', type: 'expense' }));

    expect(response.status).toBe(201);
    expect((categoryService.create as any).mock.calls[0][0].icon).toBe('tag');
  });

  it('rejects an unknown icon', async () => {
    await expectRejected('badge-percent', `Icon must be one of: ${CATEGORY_ICON_KEYS.join(', ')}`);
  });

  it('rejects an empty icon', async () => {
    await expectRejected('', 'Icon is required');
  });

  it('rejects a non-string icon', async () => {
    await expectRejected(42);
  });
});
