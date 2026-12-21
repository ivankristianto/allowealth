import { execFileSync } from 'child_process';

/**
 * Passes argv directly to the executable and inherits stdio.
 * @see https://nodejs.org/api/child_process.html#child_processexecfilesyncfile-args-options
 */
export function exec(command: string, args: string[], env?: Record<string, string>): void {
  try {
    execFileSync(command, args, {
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
  } catch (e: unknown) {
    const code = (e as { status?: number }).status ?? 1;
    process.exit(code);
  }
}
