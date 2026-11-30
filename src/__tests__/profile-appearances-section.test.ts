import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('profile appearances section', () => {
  it('renders ManageAppearancesForm with the current server-side theme', () => {
    const profilePageSource = readFileSync('src/pages/settings/profile.astro', 'utf8');

    expect(profilePageSource).toContain(
      "import ManageAppearancesForm from '@/components/organisms/ManageAppearancesForm.astro'"
    );
    expect(profilePageSource).toContain(
      "import { emailVerificationService, userMetaService } from '@/services';"
    );
    expect(profilePageSource).toContain(
      'const freshSettings = await userMetaService.getUserSettings(user.id);'
    );
    expect(profilePageSource).toContain("const currentTheme = freshSettings.theme || 'system';");
    expect(profilePageSource).toContain('<ManageAppearancesForm currentTheme={currentTheme} />');
    expect(profilePageSource).not.toContain('DangerZone');
    expect(profilePageSource).toContain("title: 'Delete account'");
    expect(profilePageSource).not.toContain('const userSettings = Astro.locals.userSettings');
  });
});
