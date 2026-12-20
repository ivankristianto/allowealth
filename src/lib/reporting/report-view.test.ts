import { describe, expect, test } from 'bun:test';
import { getReportPeriods, resolveReportView } from './report-view';

const timeZone = 'Asia/Jakarta';
const resolve = (query: string, cookie?: string) =>
  resolveReportView(new URL(`http://localhost/reports?${query}`), timeZone, ['IDR', 'USD'], cookie);

describe('report period selection', () => {
  test('flags an invalid or unsupported period and uses the same period as the picker', () => {
    const { monthlyPeriods, yearlyPeriods } = getReportPeriods(timeZone);
    for (const invalid of ['2026-99', '1999-01', '2100-01']) {
      expect(resolve(`range=monthly&period=${invalid}`)).toMatchObject({
        period: monthlyPeriods[0].key,
        label: monthlyPeriods[0].label,
        periodUnavailable: true,
      });
    }
    expect(resolve('range=yearly&period=0000')).toMatchObject({
      period: yearlyPeriods[0].key,
      label: yearlyPeriods[0].label,
      periodUnavailable: true,
    });
  });

  test('keeps a supported historical period and the currency encoded in the return URL', () => {
    const { monthlyPeriods } = getReportPeriods(timeZone);
    const period = monthlyPeriods.at(-1)!;
    expect(resolve(`range=monthly&period=${period.key}&currency=USD`, 'IDR')).toMatchObject({
      period: period.key,
      currency: 'USD',
      periodUnavailable: false,
    });
  });

  test('rejects a monthly period for a yearly view and keeps the cookie currency', () => {
    const { monthlyPeriods, yearlyPeriods } = getReportPeriods(timeZone);
    expect(
      resolve(`range=yearly&period=${monthlyPeriods[0].key}&currency=XXX`, 'USD')
    ).toMatchObject({
      range: 'yearly',
      period: yearlyPeriods[0].key,
      currency: 'USD',
      periodUnavailable: true,
    });
  });

  test('defaults to the current monthly period and workspace currency without URL preferences', () => {
    const { monthlyPeriods } = getReportPeriods(timeZone);
    expect(resolve('')).toMatchObject({
      range: 'monthly',
      period: monthlyPeriods[0].key,
      currency: 'IDR',
      periodUnavailable: false,
    });
  });
});
