import { describe, expect, it } from 'bun:test';
import type { APIContext } from 'astro';
import { formatCurrency } from '@/lib/formatting/currency';
import { createHiddenDecimals } from './hidden-decimals';

function contextFor(locals: Partial<App.Locals>): APIContext {
  return { locals, isPrerendered: false } as unknown as APIContext;
}

const renderAmount = async () => new Response(formatCurrency('1500.50', 'IDR'));

describe('hidden decimals middleware', () => {
  it('renders the rest of the request with the workspace setting', async () => {
    const middleware = createHiddenDecimals(async () => ['IDR']);
    const response = await middleware(
      contextFor({ user: { workspaceId: 'workspace-1' } as App.Locals['user'] }),
      renderAmount
    );
    expect(await (response as Response).text()).toBe('Rp1.501');
    expect(formatCurrency('1500.50', 'IDR')).toBe('Rp1.500,50');
  });

  it('leaves app-password requests and signed-out requests exact', async () => {
    const reads: string[] = [];
    const middleware = createHiddenDecimals(async (id) => (reads.push(id), ['IDR']));
    const user = { workspaceId: 'workspace-1' } as App.Locals['user'];
    const bearer = await middleware(
      contextFor({ user, appPassword: { tokenId: 't', permissions: [] } }),
      renderAmount
    );
    const signedOut = await middleware(contextFor({ user: null }), renderAmount);
    expect(await (bearer as Response).text()).toBe('Rp1.500,50');
    expect(await (signedOut as Response).text()).toBe('Rp1.500,50');
    expect(reads).toEqual([]);
  });
});
