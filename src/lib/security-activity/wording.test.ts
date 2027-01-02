import { describe, expect, test } from 'bun:test';
import { activityGroup } from './filters';
import { activityDetail, activityKind, activitySentence } from './wording';

const record = (action: string, entityType: string, newValue?: unknown, oldValue?: unknown) => ({
  action,
  entityType,
  newValue: newValue === undefined ? null : JSON.stringify(newValue),
  oldValue: oldValue === undefined ? null : JSON.stringify(oldValue),
});
const sentence = (action: string, entityType: string, count = 1) =>
  activitySentence('You', activityKind(record(action, entityType)), count);

describe('activitySentence', () => {
  const sentences: Array<[string, string, number, string]> = [
    ['update', 'passkey', 2, 'You renamed 2 passkeys'],
    ['create', 'transaction', 1700, 'You added 1,700 transactions'],
    ['login', 'session', 1, 'You signed in'],
    ['delete', 'app_password', 1, 'You revoked an app password'],
    ['odd_action', 'thing', 1, 'You made another change (odd action)'],
    ['constructor', 'toString', 1, 'You made another change (constructor)'],
  ];
  test('says who did what, once or many times', () => {
    for (const [action, entityType, count, expected] of sentences) {
      expect(sentence(action, entityType, count)).toBe(expected);
    }
  });

  test('tells a file import from a single new transaction', () => {
    const imported = record('create', 'transaction', { action: 'csv_import', imported: 12 });

    expect(activitySentence('You', activityKind(imported), 1)).toBe(
      'You imported transactions from a file'
    );
    expect(activityDetail(imported)).toBe('12 added, 0 skipped');
  });
});

describe('activityDetail', () => {
  test('shows the description and amount of a transaction', () => {
    const value = { description: 'Fuel', amount: '200000', currency: 'IDR', account_id: 'acc_1' };

    expect(activityDetail(record('create', 'transaction', value))).toBe('Fuel, Rp200.000');
    expect(activityDetail(record('delete', 'transaction', undefined, value))).toBe(
      'Fuel, Rp200.000'
    );
  });

  test('says what was blocked without the path or ids', () => {
    const cases: Array<[object, string]> = [
      [
        { subject: 'transactions:delete', path: '/api/transactions/txn_secret' },
        'Delete transactions',
      ],
      [{ subject: 'tool:add', missing: ['budgets:write'] }, 'Manage budgets'],
      [
        { subject: 'limit:category', category_id: 'cat_secret' },
        'Use a category outside its limit',
      ],
      [
        { subject: 'route:unlisted', method: 'DELETE', path: '/api/x/id_secret' },
        'Change something apps cannot change',
      ],
    ];
    for (const [value, expected] of cases) {
      expect(activityDetail(record('token_denied', 'app_password', value))).toBe(expected);
    }
  });

  test('says when an app password got other access or another name', () => {
    const before = { name: 'Agent', permissions: ['transactions:read'], limits: {} };
    const wider = { ...before, permissions: ['transactions:read', 'transactions:delete'] };

    expect(activityDetail(record('update', 'app_password', wider, before))).toBe(
      'Agent: changed access'
    );
    expect(
      activityDetail(record('update', 'app_password', { ...before, name: 'Helper' }, before))
    ).toBe('Agent is now Helper');
  });

  test('names changed fields without their stored ids', () => {
    expect(
      activityDetail(
        record('update', 'transaction', { category_id: 'new_id' }, { category_id: 'old_id' })
      )
    ).toBe('Changed category');
  });

  test('ignores values it cannot read', () => {
    expect(activityDetail({ ...record('create', 'account'), newValue: '{broken' })).toBeNull();
  });
});

test('groups by entity, blocked first, and leaves an unknown one to All', () => {
  expect(activityGroup('create', 'account')).toBe('money');
  expect(activityGroup('delete', 'app_password')).toBe('access');
  expect(activityGroup('token_denied', 'app_password')).toBe('blocked');
  expect(activityGroup('create', 'something_new')).toBeNull();
});
