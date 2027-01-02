import { describe, expect, test } from 'bun:test';
import { EXPLICIT_ACCOUNT_TYPES } from '@/lib/constants/account-categories';
import { CATEGORY_INTENTS } from '@/lib/enums';
import {
  CHECK_ACCOUNT_TYPE_OPTIONS,
  CHECK_INTENT_OPTIONS,
  MAX_CHECK_LABEL_LENGTH,
  splitCheckRows,
} from './classification-labels';

describe('classification check choices', () => {
  test('cover every intent and account type, each short enough for its select', () => {
    expect(CHECK_INTENT_OPTIONS.map((option) => option.value)).toEqual([...CATEGORY_INTENTS]);
    expect(CHECK_ACCOUNT_TYPE_OPTIONS.map((option) => option.value)).toEqual([
      'other',
      ...EXPLICIT_ACCOUNT_TYPES,
    ]);
    for (const { label } of [...CHECK_INTENT_OPTIONS, ...CHECK_ACCOUNT_TYPE_OPTIONS]) {
      expect(label.length).toBeLessThanOrEqual(MAX_CHECK_LABEL_LENGTH);
    }
  });
});

describe('splitCheckRows', () => {
  test('shows three rows and folds the rest, but never folds a single row', () => {
    const rows = Array.from({ length: 11 }, (_, index) => index);
    expect(splitCheckRows(rows)).toEqual({ shown: [0, 1, 2], more: rows.slice(3) });
    expect(splitCheckRows([0, 1, 2, 3])).toEqual({ shown: [0, 1, 2, 3], more: [] });
    expect(splitCheckRows([0, 1, 2, 3, 4])).toEqual({ shown: [0, 1, 2], more: [3, 4] });
    expect(splitCheckRows([])).toEqual({ shown: [], more: [] });
  });
});
