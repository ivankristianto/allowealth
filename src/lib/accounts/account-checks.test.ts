import { describe, expect, it } from 'bun:test';
import { accountChecks, describeCheck, type CheckedAccount } from './account-checks';

const now = new Date(2026, 11, 11);
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const account = (overrides: Partial<CheckedAccount>): CheckedAccount => ({
  id: 'a',
  name: 'Account',
  currency: 'IDR',
  balance: '1000',
  account_class: 'liquid',
  last_updated: daysAgo(1),
  ...overrides,
});

describe('accountChecks', () => {
  it('flags a balance the month does not explain, largest gap first', () => {
    const checks = accountChecks(
      [
        account({ id: 'small', name: 'Small', balance: '1100' }),
        account({ id: 'big', name: 'Big', balance: '600' }),
        account({ id: 'fine', balance: '900' }),
      ],
      new Map([
        ['small', 1000],
        ['big', 1000],
        ['fine', 1000],
      ]),
      new Map([
        ['small', 0],
        ['big', 0],
        ['fine', -100],
      ]),
      now
    );
    expect(checks).toEqual([
      { kind: 'gap', accountId: 'big', name: 'Big', currency: 'IDR', gap: -400 },
      { kind: 'gap', accountId: 'small', name: 'Small', currency: 'IDR', gap: 100 },
    ]);
  });

  it('reads a debt the other way, and never checks investments', () => {
    const checks = accountChecks(
      [
        account({ id: 'card', account_class: 'debt', balance: '1300' }),
        account({ id: 'stocks', account_class: 'non_liquid', balance: '5000' }),
      ],
      new Map([
        ['card', 1000],
        ['stocks', 1000],
      ]),
      new Map([
        ['card', -300],
        ['stocks', 0],
      ]),
      now
    );
    expect(checks).toEqual([]);
  });

  it('never gaps a balance not updated this month', () => {
    const checks = accountChecks(
      [account({ id: 'quiet', balance: '500', last_updated: daysAgo(20) })],
      new Map([['quiet', 1000]]),
      new Map(),
      now
    );
    expect(checks).toEqual([]);
  });

  it('flags balances untouched for more than 30 days, oldest first, but not new accounts', () => {
    const checks = accountChecks(
      [
        account({ id: 'old', name: 'Old', last_updated: daysAgo(47) }),
        account({ id: 'older', name: 'Older', last_updated: daysAgo(90) }),
        account({ id: 'month', last_updated: daysAgo(30) }),
        account({ id: 'never', last_updated: null }),
      ],
      new Map(),
      new Map(),
      now
    );
    expect(checks).toEqual([
      { kind: 'stale', accountId: 'older', name: 'Older', days: 90 },
      { kind: 'stale', accountId: 'old', name: 'Old', days: 47 },
    ]);
  });
});

describe('describeCheck', () => {
  it('says a gap and a stale balance in words', () => {
    expect(
      describeCheck({ kind: 'gap', accountId: 'a', name: 'A', currency: 'IDR', gap: 500_000 })
    ).toBe('Rp500.000 above its transactions');
    expect(
      describeCheck({ kind: 'gap', accountId: 'a', name: 'A', currency: 'USD', gap: -4.5 })
    ).toBe('$4.50 below its transactions');
    expect(describeCheck({ kind: 'stale', accountId: 'a', name: 'A', days: 47 })).toBe(
      'Not updated in 47 days'
    );
  });
});
