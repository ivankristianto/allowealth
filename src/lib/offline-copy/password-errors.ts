import { OFFLINE_COPY_PASSWORD_MIN_LENGTH as MIN_LENGTH } from './envelope';

export const PASSWORD_FIELD = 'offline-copy-password';
export const REPEAT_FIELD = 'offline-copy-repeat';

export function copyPasswordErrors(password: string, repeat: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!password) {
    errors[PASSWORD_FIELD] = `Enter a password of at least ${MIN_LENGTH} characters.`;
  } else if (password.length < MIN_LENGTH) {
    errors[PASSWORD_FIELD] = `Use at least ${MIN_LENGTH} characters. You typed ${password.length}.`;
  }
  if (!repeat) errors[REPEAT_FIELD] = 'Type the same password again.';
  else if (repeat !== password) errors[REPEAT_FIELD] = 'The two passwords are not the same.';
  return errors;
}
