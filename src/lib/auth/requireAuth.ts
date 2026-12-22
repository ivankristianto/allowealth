/**
 * Protected Route Helper
 *
 * Utility function to protect routes by checking if user is authenticated.
 * Redirects to login page with return URL if not authenticated.
 *
 * Usage in Astro pages:
 * ```astro
 * ---
 * import { requireAuth } from '@/lib/auth/requireAuth';
 *
 * const redirect = requireAuth(Astro);
 * if (redirect) return redirect;
 * ---
 * ```
 */

/**
 * Authentication check result
 * - If user is authenticated: returns null (allow access)
 * - If user is not authenticated: returns a redirect response
 */
export type AuthCheckResult = Response | null;

/**
 * Require authentication for a route
 *
 * Checks if the user is authenticated via Astro.locals.user.
 * If not authenticated, redirects to the login page with the original URL
 * preserved as a query parameter for post-login redirect.
 *
 * @param astro - Astro global object
 * @param redirectTo - Path to redirect to when not authenticated (default: '/login')
 * @returns Response if not authenticated, null if authenticated
 *
 * @example
 * ```astro
 * ---
 * import { requireAuth } from '@/lib/auth/requireAuth';
 *
 * // Check authentication at the top of your protected page
 * const redirectResponse = requireAuth(Astro);
 * if (redirectResponse) {
 *   return redirectResponse;
 * }
 *
 * // User is authenticated, proceed with page logic
 * const user = Astro.locals.user;
 * ---
 * ```
 */
export function requireAuth(astro: any, redirectTo: string = '/login'): AuthCheckResult {
  if (!astro.locals?.user) {
    // User is not authenticated - redirect to login
    const returnUrl = astro.url.pathname + astro.url.search;
    const loginUrl = `${redirectTo}?redirect=${encodeURIComponent(returnUrl)}`;

    return astro.redirect(loginUrl, 302); // 302 Found - temporary redirect
  }

  // User is authenticated - allow access
  return null;
}

/**
 * Require super admin role for a route
 *
 * Checks if the user is authenticated and has super_admin role.
 * If not authenticated, redirects to the login page.
 * If authenticated but not super_admin, returns a 403 Forbidden response.
 *
 * @param astro - Astro global object
 * @returns Response if not authorized, null if authorized
 *
 * @example
 * ```astro
 * ---
 * import { requireSuperAdmin } from '@/lib/auth/requireAuth';
 *
 * const authResponse = requireSuperAdmin(Astro);
 * if (authResponse) {
 *   return authResponse;
 * }
 * ---
 * ```
 */
export function requireSuperAdmin(astro: any): AuthCheckResult {
  const authResult = requireAuth(astro);
  if (authResult) return authResult;

  if (astro.locals?.user?.role !== 'super_admin') {
    return new Response(JSON.stringify({ error: 'Super admin access required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return null;
}
