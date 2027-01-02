import { describe, expect, test } from 'bun:test';
import { INVESTABLE_ASSET_CLASSES } from '@/lib/contracts/fire-analytics';
import {
  TARGET_MIX_CLASSES,
  TARGET_SHARE_MESSAGE,
  describeTargetMix,
  parseTargetShare,
  stepTargetShare,
} from './target-mix';

describe('target mix editor rules', () => {
  test('covers exactly the investable classes', () => {
    expect(new Set<string>(TARGET_MIX_CLASSES)).toEqual(new Set(INVESTABLE_ASSET_CLASSES));
  });

  test('reads whole percentages and treats an empty field as 0', () => {
    expect(['', ' 33 ', '0', '100'].map(parseTargetShare)).toEqual([0, 33, 0, 100]);
    expect(['101', '3.5', '3,5', '-5', 'a'].map(parseTargetShare)).toEqual(Array(5).fill(null));
  });

  test('steps by 5 within 0 and 100', () => {
    expect(stepTargetShare('', 1)).toBe(5);
    expect(stepTargetShare('33', -1)).toBe(28);
    expect(stepTargetShare('3', -1)).toBe(0);
    expect(stepTargetShare('98', 1)).toBe(100);
  });

  test('says what is missing until the total is 100%', () => {
    const draft = (gold: number | null) => ({ stock: 40, bond: 30, mutual_fund: 20, gold });
    const status = (gold: number | null) => describeTargetMix(draft(gold));
    expect(status(9)).toEqual({
      complete: false,
      text: '99%, add 1%',
      problem: 'The total is 99%, add 1%',
    });
    expect(status(11)).toMatchObject({ complete: false, text: '101%, remove 1%' });
    expect(status(10)).toEqual({ complete: true, text: '100%', problem: null });
    expect(status(null)).toMatchObject({ complete: false, problem: TARGET_SHARE_MESSAGE });
  });
});
