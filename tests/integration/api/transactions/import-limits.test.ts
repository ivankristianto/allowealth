import { describe, expect, it } from 'bun:test';
import type { APIContext } from 'astro';
import { POST } from '@/pages/api/transactions/import/index';

const HEADER = 'date,type,amount,currency,category,account,description';
const ROW = '2026-01-15,expense,10000,IDR,Food,Cash,Lunch';

function importRequest(csv: string): APIContext {
  const form = new FormData();
  form.set('csv_file', new File([csv], 'import.csv', { type: 'text/csv' }));
  return {
    request: new Request('http://localhost/api/transactions/import', {
      method: 'POST',
      body: form,
    }),
    locals: { user: { id: 'user-1', workspaceId: 'workspace-1', role: 'admin' } },
  } as unknown as APIContext;
}

// Both limits are checked before any row reaches the service
describe('POST /api/transactions/import limits', () => {
  it('rejects a file over 5 MB with 413', async () => {
    const response = await POST(importRequest('x'.repeat(5 * 1024 * 1024 + 1)));

    expect(response.status).toBe(413);
    expect(await response.text()).toContain('maximum limit of 5MB');
  });

  it('rejects more than 500 data rows', async () => {
    const csv = [HEADER, ...Array.from({ length: 501 }, () => ROW)].join('\n');
    const response = await POST(importRequest(csv));

    expect(response.status).toBe(400);
    expect(await response.text()).toContain('maximum of 500 rows. Found 501');
  });
});
