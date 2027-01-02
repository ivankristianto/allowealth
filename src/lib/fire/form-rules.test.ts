import { describe, expect, it } from 'bun:test';
import { safeParse } from 'valibot';
import {
  REAL_RETURN_RANGE,
  TARGET_AGE_RANGE,
  fireSettingsSchema,
} from '@/lib/contracts/fire-analytics';
import { validateFirePlan, validateFxRate, validateSinkingFund } from './form-rules';

const limits = { currentYear: 2026, realReturn: REAL_RETURN_RANGE, targetAge: TARGET_AGE_RANGE };
const plan = {
  birth_year: '1988',
  target_fire_age: '50',
  default_real_return_pct: '4.5',
  primary_swr_pct: '4.0',
  conservative_swr_pct: '3.5',
  emergency_fund_months: '12',
  default_fx_rate: '16000',
};

const stored = (values: typeof plan) => ({
  birth_year: Number(values.birth_year),
  target_fire_age: Number(values.target_fire_age),
  default_real_return_pct: values.default_real_return_pct,
  primary_swr_pct: values.primary_swr_pct,
  conservative_swr_pct: values.conservative_swr_pct,
  emergency_fund_months: Number(values.emergency_fund_months),
  default_fx_rate: values.default_fx_rate,
});

describe('validateFirePlan', () => {
  it('accepts a complete plan and one with the optional fields empty', () => {
    expect(validateFirePlan(plan, limits)).toEqual({});
    expect(
      validateFirePlan(
        { ...plan, birth_year: '', target_fire_age: ' ', default_fx_rate: '' },
        limits
      )
    ).toEqual({});
  });

  it('names the field for each value outside what the simulator uses', () => {
    const errors = validateFirePlan(
      { ...plan, default_real_return_pct: '12', target_fire_age: '70', birth_year: '2030' },
      limits
    );

    expect(errors).toEqual({
      birth_year: 'Enter a year from 1900 to 2026, or leave it empty.',
      target_fire_age: 'Enter an age from 45 to 60, or leave it empty.',
      default_real_return_pct: 'Enter a percentage from 4 to 8, such as 4.5.',
    });
  });

  it('refuses a cautious rate above the withdrawal rate', () => {
    expect(validateFirePlan({ ...plan, conservative_swr_pct: '4.5' }, limits)).toEqual({
      conservative_swr_pct: 'The cautious rate must not be above the withdrawal rate.',
    });
    expect(validateFirePlan({ ...plan, conservative_swr_pct: '4.0' }, limits)).toEqual({});
  });

  it('refuses malformed numbers', () => {
    const errors = validateFirePlan(
      {
        ...plan,
        primary_swr_pct: '0',
        conservative_swr_pct: '3,5',
        emergency_fund_months: '1.5',
        default_fx_rate: '16.250,5',
      },
      limits
    );

    expect(Object.keys(errors).sort()).toEqual([
      'conservative_swr_pct',
      'default_fx_rate',
      'emergency_fund_months',
      'primary_swr_pct',
    ]);
  });

  it('takes a default rate with the decimals a strong primary currency needs', () => {
    for (const rate of ['16000', '16000.5', '0.0000630909912327', '0.000000000000000001']) {
      const values = { ...plan, default_fx_rate: rate };
      expect(validateFirePlan(values, limits)).toEqual({});
      expect(safeParse(fireSettingsSchema, { ...stored(values) }).success).toBe(true);
    }
    for (const rate of ['0.0000000000000000001', '0.000', '1e-5', '16.250,5']) {
      const values = { ...plan, default_fx_rate: rate };
      expect(Object.keys(validateFirePlan(values, limits))).toEqual(['default_fx_rate']);
      expect(safeParse(fireSettingsSchema, { ...stored(values) }).success).toBe(false);
    }
  });

  it('agrees with the server schema on the same values', () => {
    for (const change of [
      {},
      { default_real_return_pct: '3.9' },
      { default_real_return_pct: '8.01' },
      { target_fire_age: '44' },
      { target_fire_age: '61' },
      { conservative_swr_pct: '4.01' },
      { primary_swr_pct: '21' },
    ]) {
      const values = { ...plan, ...change };
      const clientAccepts = Object.keys(validateFirePlan(values, limits)).length === 0;
      expect(safeParse(fireSettingsSchema, stored(values)).success).toBe(clientAccepts);
    }
  });
});

describe('validateFxRate', () => {
  it('accepts a month and a plain rate', () => {
    expect(validateFxRate({ month: '2026-01', rate: '16250.5' })).toEqual({});
  });

  it('explains a rate typed with a comma or thousands separators', () => {
    expect(validateFxRate({ month: '2026-01', rate: '16.250,5' })).toEqual({
      rate: 'Use digits with a dot for decimals, up to 6 of them, such as 16250.5.',
    });
    expect(validateFxRate({ month: '2026-01', rate: '0.000' }).rate).toBe(
      'The rate must be greater than 0.'
    );
    expect(validateFxRate({ month: '', rate: '' })).toEqual({
      month: 'Choose a month, such as 2026-01.',
      rate: 'Enter a rate.',
    });
  });
});

describe('validateSinkingFund', () => {
  const fund = {
    name: 'School fees',
    target_amount: '6000000',
    monthly_allocation: '500000',
    start_month: '2026-07',
  };

  it('accepts a fund, including one that sets nothing aside yet', () => {
    expect(validateSinkingFund(fund)).toEqual({});
    expect(validateSinkingFund({ ...fund, monthly_allocation: '0' })).toEqual({});
  });

  it('names each field that is wrong', () => {
    expect(
      validateSinkingFund({
        name: ' ',
        target_amount: '0',
        monthly_allocation: 'abc',
        start_month: '2026-13',
      })
    ).toEqual({
      name: 'Give the fund a name.',
      target_amount: 'The target must be greater than 0.',
      monthly_allocation: 'Use a plain number with up to 2 decimals, such as 500000.',
      start_month: 'Choose a month, such as 2026-01.',
    });
    expect(validateSinkingFund({ ...fund, name: 'x'.repeat(101) }).name).toBe(
      'Use 100 characters or fewer.'
    );
  });
});
