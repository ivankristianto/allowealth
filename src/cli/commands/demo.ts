/* eslint-disable no-console -- CLI output is intentional */
import { defineCommand } from 'citty';
import { legacyTargetArgs } from '../lib/common-args';

import { DEFAULT_SEED_MONTHS } from '@/db/seed/lib/run';
import { exec } from '../lib/exec';
import { toWipeFlags, wipeArgs, wipeFlagArgv } from '../lib/wipe-args';
import type { WipeFlags } from '@/db/wipe-guard';

/**
 * argv for the empty and seed steps. Both get the approved flags: empty.ts leaves the
 * Better Auth user table behind, so a seed run without --force would refuse halfway.
 */
export function demoResetSteps(flags: WipeFlags): string[][] {
  const forwarded = wipeFlagArgv(flags);
  return [
    ['run', 'src/db/empty.ts', ...forwarded],
    ['run', 'src/db/seed/index.ts', ...forwarded],
  ];
}

export default defineCommand({
  meta: { name: 'demo', description: 'Demo environment management commands' },
  subCommands: {
    reset: defineCommand({
      meta: {
        name: 'reset',
        description: `Wipe all data and reseed with the default demo dataset (${DEFAULT_SEED_MONTHS} months)`,
      },
      args: {
        ...legacyTargetArgs,
        ...wipeArgs,
      },
      async run({ args }) {
        const { enforceWipeGuard, resolveDatabasePath } = await import('@/db/wipe-guard');

        const dbPath = resolveDatabasePath();
        const flags = toWipeFlags(args);
        enforceWipeGuard({ dbPath, action: 'reset demo data in', ...flags });

        console.log('Resetting demo data...');
        const env = { DATABASE_URL: dbPath };
        for (const step of demoResetSteps(flags)) {
          exec('bun', step, env);
        }
        console.log('✅ Demo data reset complete.');
      },
    }),
  },
});
