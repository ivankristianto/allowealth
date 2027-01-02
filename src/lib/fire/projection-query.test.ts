import { describe, expect, it } from 'bun:test';
import { safeParse } from 'valibot';
import { fireProjectionRequestSchema } from '@/lib/contracts/fire-analytics';
import { projectionQuery } from './projection-query';

const range = { startDate: '2025-12-01', endDate: '2026-11-30' };
const controls = {
  realReturnPct: '5.5',
  deployExcessCash: true,
  redirectRolloffs: false,
  annualTrim: '12000000',
};

describe('projectionQuery', () => {
  it('sends the range and every control', () => {
    expect(projectionQuery(range, controls).toString()).toBe(
      'start_date=2025-12-01&end_date=2026-11-30&real_return_pct=5.5&deploy_excess_cash=true&redirect_rolloffs=false&annual_trim=12000000'
    );
  });

  it('sends no trim for an empty or unreadable amount', () => {
    for (const annualTrim of ['', 'abc', '-5', '1.234']) {
      expect(projectionQuery(range, { ...controls, annualTrim }).get('annual_trim')).toBe('0');
    }
  });

  it('builds a query the route accepts', () => {
    const query = Object.fromEntries(projectionQuery(range, { ...controls, annualTrim: '' }));

    expect(safeParse(fireProjectionRequestSchema, query).success).toBe(true);
  });
});
