import { describe, expect, it } from 'bun:test';
import { requireAuth, requireSuperAdmin } from './requireAuth';

type Role = 'super_admin' | 'admin' | 'member';

// The slice of Astro's page global these helpers read
function astroContext(path: string, role?: Role) {
  const url = new URL(path, 'http://localhost');
  return {
    url,
    locals: role ? { user: { id: 'user-1', role, workspaceId: 'ws-1' } } : {},
    redirect: (location: string, status = 302) =>
      new Response(null, { status, headers: { Location: location } }),
  };
}

async function errorBody(response: Response | null) {
  expect(response).toBeInstanceOf(Response);
  return { status: response!.status, body: await response!.json() };
}

describe('requireAuth', () => {
  it('lets a signed-in user through', () => {
    expect(requireAuth(astroContext('/budget', 'member'))).toBeNull();
  });

  it('redirects a guest to login with the path and query to return to', () => {
    const response = requireAuth(astroContext('/transactions?type=income&page=2'));

    expect(response?.status).toBe(302);
    expect(response?.headers.get('Location')).toBe(
      '/login?redirect=%2Ftransactions%3Ftype%3Dincome%26page%3D2'
    );
  });

  it('uses a custom login path when given', () => {
    const response = requireAuth(astroContext('/admin'), '/signin');
    expect(response?.headers.get('Location')).toBe('/signin?redirect=%2Fadmin');
  });

  it('treats missing locals as signed out', () => {
    const context = { ...astroContext('/budget'), locals: undefined };
    expect(requireAuth(context)?.status).toBe(302);
  });
});

describe('requireSuperAdmin', () => {
  it('lets a super admin through', () => {
    expect(requireSuperAdmin(astroContext('/admin', 'super_admin'))).toBeNull();
  });

  it('redirects a guest to login before checking the role', () => {
    expect(requireSuperAdmin(astroContext('/admin'))?.status).toBe(302);
  });

  for (const role of ['admin', 'member'] as const) {
    it(`returns a JSON 403 for a workspace ${role}`, async () => {
      const response = requireSuperAdmin(astroContext('/admin', role));

      expect(await errorBody(response)).toEqual({
        status: 403,
        body: { error: 'Super admin access required' },
      });
      expect(response?.headers.get('Content-Type')).toBe('application/json');
    });
  }
});
