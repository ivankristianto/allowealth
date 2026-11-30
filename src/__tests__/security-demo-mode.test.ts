import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('sign-in and apps settings demo mode restrictions', () => {
  it('reads demo mode in frontmatter', () => {
    for (const path of ['src/pages/settings/security.astro', 'src/pages/settings/apps.astro']) {
      const source = read(path);
      expect(source).toContain("import { isDemoMode } from '@/lib/demo-mode';");
      expect(source).toContain('const demoMode = isDemoMode();');
    }
  });

  it('replaces two-step, password and sessions with demo-mode notices', () => {
    const source = read('src/pages/settings/security.astro');

    expect(source).toContain('demoMode ? (');
    expect(source).toContain("demoNotice('Two-step verification and session controls')");
    expect(source).toContain("demoNotice('Password changes')");
    expect(source).toContain('<SecurityMfaCard');
    expect(source).toContain('{!demoMode && <SecuritySessionsCard sessions={activeSessions} />}');
  });

  it('hides app passwords in demo mode', () => {
    expect(read('src/pages/settings/apps.astro')).toContain('{!demoMode && (');
  });
});
