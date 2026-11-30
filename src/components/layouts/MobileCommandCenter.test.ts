import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { isNavPathActive } from './mobile-nav';

const source = readFileSync('src/components/layouts/MobileCommandCenter.astro', 'utf8');
const clientSource = readFileSync('src/components/layouts/MobileCommandCenter.client.ts', 'utf8');

describe('MobileCommandCenter', () => {
  describe('isNavPathActive', () => {
    it('matches the dashboard root and nested routes', () => {
      expect(isNavPathActive('/dashboard', '/')).toBe(true);
      expect(isNavPathActive('/dashboard', '/dashboard')).toBe(true);
      expect(isNavPathActive('/dashboard', '/dashboard/overview')).toBe(true);
    });

    it('matches nested routes', () => {
      expect(isNavPathActive('/transactions', '/transactions/export')).toBe(true);
      expect(isNavPathActive('/budget', '/budget/history')).toBe(true);
      expect(isNavPathActive('/reports', '/reports/monthly')).toBe(true);
    });

    it('does not match unrelated routes or shared prefixes', () => {
      expect(isNavPathActive('/budget', '/budgets')).toBe(false);
      expect(isNavPathActive('/reports', '/report')).toBe(false);
      expect(isNavPathActive('/accounts', '/dashboard')).toBe(false);
    });
  });

  describe('tab bar', () => {
    it('docks to the bottom edge and is found by data-bottom-nav', () => {
      expect(source).toMatch(
        /class="fixed inset-x-0 bottom-0 [^"]*"\s+aria-label="Mobile navigation"\s+data-bottom-nav/
      );
    });

    it('has Home, Activity, Accounts and More around a centre add button', () => {
      for (const label of ["label: 'Home'", "label: 'Activity'", "label: 'Accounts'"]) {
        expect(source).toContain(label);
      }
      expect(source).toContain('grid-cols-5');
      expect(source).toMatch(/>\s*More\s*<\/button>/);
    });

    it('gives every slot a 48px touch target', () => {
      expect(source).toContain("'flex h-full min-h-12 w-full");
      expect(source).toMatch(
        /size-12 min-h-12[^"]*"\s+data-open-transaction-drawer\s+aria-label="Add transaction"/
      );
      expect(source).toContain('<Plus ');
      expect(source).not.toContain('favicon.svg');
    });
  });

  describe('More sheet', () => {
    it('is a native dialog that closes on a backdrop tap', () => {
      expect(source).toMatch(/<dialog\s+id="more-sheet"\s+class="modal modal-sheet"/);
      expect(source).toContain('data-backdrop-close');
      expect(source).toContain('aria-controls="more-sheet"');
      expect(source).toMatch(/<form method="dialog">/);
    });

    it('opens with showModal and leaves focus and Escape to the browser', () => {
      expect(clientSource).toContain('showModal()');
      expect(clientSource).not.toMatch(/key === 'Tab'|key === 'Escape'/);
      expect(source).not.toContain('aria-modal');
    });

    it('links every page the tab bar does not', () => {
      for (const href of ['/budget', '/recurring', '/reports', '/forecast', '/calculators']) {
        expect(source).toContain(`href: '${href}'`);
      }
      for (const href of ['/settings', '/settings/security']) {
        expect(source).toContain(`href: '${href}'`);
      }
      expect(source).not.toContain("href: '/profile'");
      expect(source).toContain('data-logout-button');
    });

    it('opens the profile from the name at the top of the sheet', () => {
      expect(source).toContain('href="/settings/profile"');
      expect(source).toContain('data-more-profile-link');
    });

    it('keeps docs opened in a new tab', () => {
      expect(source).toContain('href="https://docs.allowealth.io"');
      expect(source).toContain('target="_blank"');
      expect(source).toContain('rel="noopener noreferrer"');
      expect(source).toContain('aria-label="Documentation (opens in new tab)"');
    });
  });
});
