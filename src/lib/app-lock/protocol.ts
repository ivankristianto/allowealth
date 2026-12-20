export type AppLockAction = 'enable' | 'disable' | 'unlock';

export const APP_LOCK_IDLE_MS = 10 * 60 * 1000;
export const APP_LOCK_PAGE = '/app-lock';
export const APP_LOCK_API = '/api/app-lock';
export const APP_LOCK_GRANT = 'X-Allowealth-App-View';
export const APP_LOCK_TICKET = 'app-lock-ticket';
export const APP_LOCK_RETURN = 'return';
export const APP_LOCK_SIGN_OUT = 'allowealth.app-lock-sign-out';
