import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('profile settings demo mode restrictions', () => {
  it('passes demoMode from the profile section into ManageAccountForms', () => {
    const profileSource = readFileSync('src/pages/settings/profile.astro', 'utf8');

    expect(profileSource).toContain("import { isDemoMode } from '@/lib/demo-mode';");
    expect(profileSource).toContain('const demoMode = isDemoMode();');
    expect(profileSource).toContain(
      '<ManageAccountForms user={user} pendingEmail={pendingEmail} demoMode={demoMode} />'
    );
  });

  it('replaces profile editing with a demo-mode notice', () => {
    const formsSource = readFileSync('src/components/organisms/ManageAccountForms.astro', 'utf8');

    expect(formsSource).toContain('demoMode?: boolean;');
    expect(formsSource).toContain(
      'const { user, pendingEmail = null, demoMode = false } = Astro.props;'
    );
    expect(formsSource).toContain('Profile editing is disabled in demo mode.');
  });
});
