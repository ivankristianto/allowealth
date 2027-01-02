import { describe, expect, test } from 'bun:test';
import { shortIpAddress } from './ip-address';

describe('shortIpAddress', () => {
  const cases: Array<[address: string, short: string]> = [
    ['2001:0db8:04f2:1a00:0000:0000:0000:0000', '2001:db8:4f2:1a00::'],
    ['0000:0000:0000:0000:0000:0000:0000:0000', 'Unknown IP'],
    ['203.0.113.24', '203.0.113.24'],
    ['::ffff:203.0.113.24', '::ffff:203.0.113.24'],
    ['Unknown IP', 'Unknown IP'],
    ['not:an:address', 'not:an:address'],
  ];

  for (const [address, short] of cases) {
    test(`${address} becomes ${short}`, () => {
      expect(shortIpAddress(address)).toBe(short);
    });
  }
});
