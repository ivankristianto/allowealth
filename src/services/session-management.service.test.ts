import { describe, it, expect } from 'bun:test';
import { SessionManagementService } from './session-management.service';

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sess-1',
    token: 'tok-1',
    userId: 'user-1',
    ipAddress: '192.168.1.1',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    createdAt: new Date('2026-03-01'),
    updatedAt: new Date('2026-03-01'),
    expiresAt: new Date('2026-04-01'),
    ...overrides,
  };
}

describe('SessionManagementService', () => {
  describe('listForUser', () => {
    it('returns the current session first', () => {
      const sessions = [
        makeSession({ id: 'sess-1', token: 'tok-1' }),
        makeSession({ id: 'sess-2', token: 'tok-2' }),
        makeSession({ id: 'sess-3', token: 'tok-3' }),
      ];

      const result = SessionManagementService.listForUser(sessions, 'tok-2');
      expect(result[0].id).toBe('sess-2');
      expect(result[0].isCurrent).toBe(true);
    });

    it('marks non-current sessions as not current', () => {
      const sessions = [
        makeSession({ id: 'sess-1', token: 'tok-1' }),
        makeSession({ id: 'sess-2', token: 'tok-2' }),
      ];

      const result = SessionManagementService.listForUser(sessions, 'tok-1');
      expect(result[0].isCurrent).toBe(true);
      expect(result[1].isCurrent).toBe(false);
    });

    it('maps missing userAgent to "Unknown device"', () => {
      const sessions = [makeSession({ userAgent: null })];
      const result = SessionManagementService.listForUser(sessions, 'tok-1');
      expect(result[0].deviceLabel).toBe('Unknown device');
    });

    it('maps missing ipAddress to "Unknown IP"', () => {
      const sessions = [makeSession({ ipAddress: null })];
      const result = SessionManagementService.listForUser(sessions, 'tok-1');
      expect(result[0].ipAddress).toBe('Unknown IP');
    });

    const userAgents: [deviceLabel: string, userAgent: string][] = [
      [
        'Safari on iPhone',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
      ],
      [
        'iPhone',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      ],
      [
        'Chrome on iPhone',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1',
      ],
      [
        'Firefox on iPhone',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/143.0 Mobile/15E148 Safari/605.1.15',
      ],
      [
        'Edge on iPhone',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/140.0.3485.54 Mobile/15E148 Safari/604.1',
      ],
      [
        'Safari on iPad',
        'Mozilla/5.0 (iPad; CPU OS 12_5_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
      ],
      [
        'Safari on iPod',
        'Mozilla/5.0 (iPod touch; CPU iPhone OS 12_5_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
      ],
      [
        'Chrome on Android',
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      ],
      [
        'Edge on Android',
        'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 EdgA/140.0.0.0',
      ],
      [
        'Firefox on Android',
        'Mozilla/5.0 (Android 15; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0',
      ],
      [
        'Chrome on ChromeOS',
        'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      ],
      [
        'Chrome on macOS',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      ],
      [
        'Safari on macOS',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
      ],
      [
        'Edge on Windows',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
      ],
      [
        'Firefox on Linux',
        'Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0',
      ],
      ['Unknown browser', 'curl/8.7.1'],
    ];

    for (const [deviceLabel, userAgent] of userAgents) {
      it(`labels the device "${deviceLabel}"`, () => {
        const [session] = SessionManagementService.listForUser(
          [makeSession({ userAgent })],
          'tok-1'
        );
        expect(session.deviceLabel).toBe(deviceLabel);
      });
    }
  });

  describe('revokeSession', () => {
    it('rejects revoking the current session', () => {
      expect(() => SessionManagementService.validateRevoke('tok-current', 'tok-current')).toThrow(
        'Cannot revoke the current session'
      );
    });

    it('allows revoking a different session', () => {
      expect(() =>
        SessionManagementService.validateRevoke('tok-other', 'tok-current')
      ).not.toThrow();
    });
  });
});
