import type { AstroCookies } from 'astro';

const COOKIE = 'scheduleAmounts';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export type ScheduleAmounts = 'exact' | 'thousands';

const isChoice = (value: string | null | undefined): value is ScheduleAmounts =>
  value === 'exact' || value === 'thousands';

/**
 * Whether the schedule shows exact amounts. `?amounts=` sets the choice and remembers it in
 * a cookie; without it the remembered choice applies, and exact is the fallback.
 */
export function resolveExactAmounts(query: URLSearchParams, cookies: AstroCookies): boolean {
  const requested = query.get('amounts');
  const remembered = cookies.get(COOKIE)?.value;
  if (isChoice(requested)) {
    if (requested !== remembered) {
      cookies.set(COOKIE, requested, {
        path: '/',
        maxAge: ONE_YEAR_SECONDS,
        sameSite: 'lax',
        httpOnly: true,
        secure: import.meta.env.PROD,
      });
    }
    return requested === 'exact';
  }
  return remembered !== 'thousands';
}
