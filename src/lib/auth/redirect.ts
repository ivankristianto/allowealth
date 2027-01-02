function isRootRelativePath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.startsWith('/\\') &&
    !lower.startsWith('/%2f') &&
    !lower.startsWith('/%5c')
  );
}

/**
 * Normalize post-auth redirect targets to same-origin relative paths.
 *
 * Reject protocol-relative, backslash-based, and encoded leading slash/backslash
 * variants so auth flows cannot be turned into open redirects.
 */
export function sanitizePostAuthRedirect(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const trimmed = value.trim();
  if (!isRootRelativePath(trimmed)) {
    return '';
  }

  try {
    const normalized = new URL(trimmed, 'http://allowealth.local');

    if (normalized.origin !== 'http://allowealth.local') {
      return '';
    }

    const path = `${normalized.pathname}${normalized.search}${normalized.hash}`;
    // Dot segments collapse during parsing, so "/.//evil.example" comes out as "//evil.example".
    return isRootRelativePath(path) ? path : '';
  } catch {
    return '';
  }
}

/** Where to land after sign-in: the validated return path, or the dashboard. */
export function postAuthDestination(value: string | null | undefined): string {
  return sanitizePostAuthRedirect(value) || '/dashboard';
}

export const GOOGLE_AUTH_ALLOWED_ORIGINS = ['https://accounts.google.com'] as const;

interface ClientAuthNavigationOptions {
  currentOrigin: string;
  allowedExternalOrigins?: readonly string[];
}

/**
 * Normalize auth result URLs before navigating on the client.
 *
 * Same-origin destinations are collapsed to path/search/hash form.
 * External destinations are allowed only when their origin is explicitly allowlisted.
 */
export function sanitizeClientAuthNavigationTarget(
  value: string | null | undefined,
  options: ClientAuthNavigationOptions
): string {
  if (!value) {
    return '';
  }

  try {
    const target = new URL(value.trim(), options.currentOrigin);

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return '';
    }

    if (target.origin === options.currentOrigin) {
      return `${target.pathname}${target.search}${target.hash}`;
    }

    if (options.allowedExternalOrigins?.includes(target.origin)) {
      return target.toString();
    }

    return '';
  } catch {
    return '';
  }
}
