import { defineCommand } from 'citty';

export default defineCommand({
  meta: {
    name: 'verify-release-image',
    description: 'Verify offline registry, Dokploy, and runtime evidence from standard input',
  },
  args: {
    phase: {
      type: 'string',
      description: 'preflight, postflight, rollback-preflight, or rollback-postflight',
      required: true,
    },
  },
  async run({ args }) {
    const { parseJson, verifyReleaseImage } = await import('../lib/verify-release-image');
    const image = verifyReleaseImage(args.phase, parseJson(await Bun.stdin.text()));
    process.stdout.write(`${image}\n`);
  },
});
