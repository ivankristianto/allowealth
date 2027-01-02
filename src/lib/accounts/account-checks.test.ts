import { describe, expect, it } from 'bun:test';
import {
  accountChecks,
  describeCheck,
  isNotableGap,
  STALE_AFTER_DAYS,
  type CheckedAccount,
} from './account-checks';

const now = new Date(2026, 11, 11);
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const account = (overrides: Partial<CheckedAccount>): CheckedAccount => ({
  id: 'a',
  name: 'Account',
  currency: 'IDR',
  balance: '1000000',
  account_class: 'liquid',
  last_updated: daysAgo(1),
  ...overrides,
});

/** One account with last month's close at `start`, this month's net `net` and its recorded balance. */
function gapsFor(overrides: Partial<CheckedAccount>, start: number, net: number | undefined) {
  const checked = account(overrides);
  return accountChecks(
    [checked],
    new Map([[checked.id, start]]),
    net === undefined ? new Map() : new Map([[checked.id, net]]),
    now
  ).filter((check) => check.kind === 'gap');
}

describe('gap rule', () => {
  it('flags a balance the month does not explain, largest gap first', () => {
    const checks = accountChecks(
      [
        account({ id: 'small', name: 'Small', balance: '1100000' }),
        account({ id: 'big', name: 'Big', balance: '600000' }),
        account({ id: 'fine', balance: '900000' }),
      ],
      new Map([
        ['small', 1_000_000],
        ['big', 1_000_000],
        ['fine', 1_000_000],
      ]),
      new Map([
        ['small', 0],
        ['big', 0],
        ['fine', -100_000],
      ]),
      now
    );
    expect(checks).toEqual([
      { kind: 'gap', accountId: 'big', name: 'Big', currency: 'IDR', gap: -400_000 },
      { kind: 'gap', accountId: 'small', name: 'Small', currency: 'IDR', gap: 100_000 },
    ]);
  });

  it('only checks accounts with transactions this month', () => {
    // A balance-only account moved by 400.000 with no transactions recorded: not a gap
    expect(gapsFor({ balance: '600000' }, 1_000_000, undefined)).toEqual([]);
    expect(gapsFor({ balance: '600000' }, 1_000_000, 0)).toHaveLength(1);
  });

  it('ignores a rupiah gap under Rp50.000', () => {
    expect(gapsFor({ balance: '1049999' }, 1_000_000, 0)).toEqual([]);
    expect(gapsFor({ balance: '1050000' }, 1_000_000, 0)).toHaveLength(1);
  });

  it('ignores a gap under 1% of the balance when that is larger than the floor', () => {
    // 1% of the recorded balance: a Rp999.999 gap on Rp100.999.999 is under its Rp1.009.999
    expect(gapsFor({ balance: '100999999' }, 100_000_000, 0)).toEqual([]);
    expect(isNotableGap(999_999, 'IDR', 100_999_999)).toBe(false);
    expect(isNotableGap(1_010_000, 'IDR', 101_000_000)).toBe(true);
    expect(gapsFor({ balance: '102000000' }, 100_000_000, 0)).toHaveLength(1);
  });

  it('uses a $5 floor for other currencies', () => {
    expect(gapsFor({ currency: 'USD', balance: '104.99' }, 100, 0)).toEqual([]);
    expect(gapsFor({ currency: 'USD', balance: '105' }, 100, 0)).toHaveLength(1);
    expect(isNotableGap(-5, 'USD', 100)).toBe(true);
  });

  it('reads a debt the other way, and never checks investments', () => {
    expect(gapsFor({ account_class: 'debt', balance: '1300000' }, 1_000_000, -300_000)).toEqual([]);
    expect(gapsFor({ account_class: 'non_liquid', balance: '5000000' }, 1_000_000, 0)).toEqual([]);
  });
});

describe('stale rule', () => {
  const staleFor = (overrides: Partial<CheckedAccount>) =>
    accountChecks([account(overrides)], new Map(), new Map(), now);

  it('marks cash and debt stale after 30 days', () => {
    expect(STALE_AFTER_DAYS.liquid).toBe(30);
    expect(staleFor({ last_updated: daysAgo(30) })).toEqual([]);
    expect(staleFor({ last_updated: daysAgo(31) })).toEqual([
      { kind: 'stale', accountId: 'a', name: 'Account', days: 31 },
    ]);
    expect(staleFor({ account_class: 'debt', last_updated: daysAgo(31) })).toHaveLength(1);
  });

  it('gives deposits and investments 90 days', () => {
    expect(staleFor({ account_class: 'non_liquid', last_updated: daysAgo(60) })).toEqual([]);
    expect(staleFor({ account_class: 'non_liquid', last_updated: daysAgo(90) })).toEqual([]);
    expect(staleFor({ account_class: 'non_liquid', last_updated: daysAgo(91) })).toHaveLength(1);
  });

  it('lists the oldest first and skips accounts never updated', () => {
    const checks = accountChecks(
      [
        account({ id: 'old', name: 'Old', last_updated: daysAgo(47) }),
        account({ id: 'older', name: 'Older', last_updated: daysAgo(90) }),
        account({ id: 'never', last_updated: null }),
      ],
      new Map(),
      new Map(),
      now
    );
    expect(checks.map((check) => check.accountId)).toEqual(['older', 'old']);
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
