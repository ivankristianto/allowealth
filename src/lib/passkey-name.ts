export const PASSKEY_NAME_MAX_LENGTH = 64;

export function passkeyDisplayName(name: string | null): string {
  return name?.trim() || 'Passkey';
}

export function passkeyNameError(name: string): string | null {
  const length = name.trim().length;
  if (length === 0) return 'Enter a name';
  if (length > PASSKEY_NAME_MAX_LENGTH) {
    return `Use ${PASSKEY_NAME_MAX_LENGTH} characters or fewer`;
  }
  return null;
}
