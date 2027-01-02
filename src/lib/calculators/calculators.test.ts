import { expect, test } from 'bun:test';
import Decimal from 'decimal.js';
import { compound } from './compound';
import { loan, PaymentPrecisionError } from './loan';
import { savings } from './savings';

const base = { principal: '1000', annualRate: '12', months: 12, compounding: 'monthly' } as const;
test('monthly compounding matches the annuity due formula without intermediate rounding', () => {
  const result = compound({
    ...base,
    contribution: { amount: '100', frequency: 'monthly', timing: 'start' },
  });
  const factor = new Decimal('1.01').pow(12);
  expect(result.finalBalance).toBe(
    factor.times(1000).plus(factor.minus(1).times(10100)).toFixed(2)
  );
});
test('yearly deposits fall on anniversaries and a last partial quarter earns simple interest', () => {
  expect(
    compound({
      ...base,
      months: 13,
      principal: '0',
      compounding: 'quarterly',
      contribution: { amount: '100', frequency: 'yearly', timing: 'end' },
    }).yearly[1]
  ).toEqual({
    year: 2,
    months: 1,
    opening: '100.00',
    deposits: '0.00',
    interest: '1.00',
    closing: '101.00',
  });
});
test('solve the monthly deposit upward and stop at the target', () => {
  expect(savings({ saved: '0', target: '100', annualRate: '0', months: 3 })).toMatchObject({
    monthlyAmount: '33.34',
    months: 3,
    totalDeposits: '100.00',
  });
});
const credit = {
  amount: '100',
  months: 3,
  method: 'annuity',
  ratePeriods: [{ months: 3, annualRate: '0' }],
} as const;
test('last payment absorbs the remainder', () => {
  expect(
    loan({ ...credit, ratePeriods: [...credit.ratePeriods] }).monthly.map((row) => row.payment)
  ).toEqual(['33.33', '33.33', '33.34']);
});

const pythonDecimalCases = [
  [1, '15165.63', '50000.00', '15065.63', '65.63'],
  [6, '16004.68', '8242.66', '2538.42', '230.54'],
  [11, '16862.26', '4446.90', '1399.69', '396.64'],
  [12, '17036.03', '4067.36', '1285.83', '429.98'],
  [13, '17210.56', '3746.23', '1189.49', '463.39'],
  [25, '19365.48', '1896.99', '634.72', '868.01'],
  [60, '26335.65', '730.55', '284.79', '2087.38'],
  [120, '41065.56', '317.71', '160.94', '4312.40'],
  [240, '85077.89', '118.18', '101.08', '9257.76'],
  [360, '159393.77', '57.36', '82.83', '14819.59'],
  [480, '284877.94', '30.69', '74.83', '20919.04'],
  [600, '496760.99', '17.19', '70.78', '27473.20'],
] as const;
for (const [months, balance, deposit, payment, interest] of pythonDecimalCases) {
  test(`Python Decimal reference at ${months} months: geometric series, deposit search and discounted payments`, () => {
    const annualRate = '5.25';
    expect(
      compound({
        ...base,
        principal: '15000',
        annualRate,
        months,
        contribution: { amount: '100', frequency: 'monthly', timing: 'end' },
      }).finalBalance
    ).toBe(balance);
    expect(savings({ target: '50000', saved: '0', annualRate, months }).monthlyAmount).toBe(
      deposit
    );
    const result = loan({
      amount: '15000',
      months,
      method: 'annuity',
      ratePeriods: [{ months, annualRate }],
    });
    expect(result.payments[0].payment).toBe(payment);
    expect(result.totalInterest).toBe(interest);
  });
}
test('flat charges the original amount at each rate and waives interest after early payoff', () => {
  const result = loan({
    amount: '1200',
    months: 12,
    method: 'flat',
    ratePeriods: [
      { months: 3, annualRate: '12' },
      { months: 9, annualRate: '24' },
    ],
    extraMonthly: '20',
    extraPayments: [{ month: 1, amount: '120' }],
  });
  expect(result.payments).toEqual([
    { startMonth: 1, payment: '112.00' },
    { startMonth: 4, payment: '124.00' },
  ]);
  expect(result).toMatchObject({
    payoffMonth: 9,
    totalInterest: '180.00',
    totalPaid: '1380.00',
    interestSaved: '72.00',
    monthsSaved: 3,
    baseline: { totalInterest: '252.00' },
  });
});
test('a one-month loan never collects an extra payment after the final installment', () => {
  expect(
    loan({
      amount: '100',
      months: 1,
      ratePeriods: [{ months: 1, annualRate: '12' }],
      method: 'annuity',
      extraMonthly: '1000',
    }).monthly[0]
  ).toMatchObject({ extra: '0.00', payment: '101.00' });
});
test('one-off payments in the same month add up and stop at the outstanding balance', () => {
  expect(
    loan({
      ...credit,
      ratePeriods: [...credit.ratePeriods],
      extraPayments: [
        { month: 1, amount: '50' },
        { month: 1, amount: '100' },
      ],
    })
  ).toMatchObject({
    monthsSaved: 2,
    totalPaid: '100.00',
    monthly: [{ extra: '66.67', closing: '0.00' }],
  });
});
test('payments that only cover interest at currency precision cannot amortize the loan', () => {
  try {
    loan({
      amount: '100',
      digits: 0,
      method: 'annuity',
      months: 600,
      ratePeriods: [{ months: 600, annualRate: '12' }],
    });
  } catch (error) {
    expect(error).toBeInstanceOf(PaymentPrecisionError);
    return;
  }
  throw new Error('Expected a payment precision error');
});
for (const digits of [0, 2, 3]) {
  test(`every payment and summary reconciles at ${digits} decimal places after a rate reset`, () => {
    const result = loan({
      amount: '50000',
      months: 37,
      digits,
      method: 'annuity',
      ratePeriods: [
        { months: 12, annualRate: '0' },
        { months: 25, annualRate: '7.75' },
      ],
      extraMonthly: '10',
      extraPayments: [{ month: 12, amount: '500' }],
    });
    const opening = new Decimal(result.baseline.monthly[12].opening);
    const rate = new Decimal('0.0775').div(12);
    expect(result.payments[1].payment).toBe(
      opening
        .mul(rate)
        .div(new Decimal(1).minus(rate.plus(1).pow(-25)))
        .toFixed(digits)
    );
    for (const schedule of [result, result.baseline]) {
      for (const rows of [schedule.monthly, schedule.yearly]) {
        let paid = new Decimal(0),
          interest = new Decimal(0),
          balance = new Decimal(50000);
        for (const row of rows) {
          expect(row.opening).toBe(balance.toFixed(digits));
          balance = balance.minus(row.principal);
          expect(balance.toFixed(digits)).toBe(row.closing);
          expect(new Decimal(row.principal).plus(row.interest).toFixed(digits)).toBe(row.payment);
          paid = paid.plus(row.payment);
          interest = interest.plus(row.interest);
        }
        expect(balance.isZero()).toBe(true);
        expect(paid.toFixed(digits)).toBe(schedule.totalPaid);
        expect(interest.toFixed(digits)).toBe(schedule.totalInterest);
      }
    }
  });
}
test('round halves up, retain subunit growth across years, and preserve large principal digits', () => {
  expect(
    compound({ ...base, principal: '9007199254740993.1235', digits: 3, annualRate: '0' })
      .finalBalance
  ).toBe('9007199254740993.124');
  expect(
    compound({
      ...base,
      principal: '1',
      digits: 0,
      months: 24,
      annualRate: '25',
      compounding: 'yearly',
    }).yearly.map((y) => y.interest)
  ).toEqual(['0', '1']);
});
test('yearly compounding accrues on monthly deposits for only their invested months', () => {
  expect(
    compound({
      ...base,
      principal: '0',
      compounding: 'yearly',
      contribution: { amount: '100', frequency: 'monthly', timing: 'end' },
    }).totalInterest
  ).toBe('66.00');
});
test('distinguish already reached, impossible, beyond 600 months and first-month goals', () => {
  const goal = { saved: '100', target: '101', annualRate: '12', monthlyAmount: '0' };
  expect(savings(goal)).toMatchObject({ status: 'within-month', months: 1, growth: '1.00' });
  expect(savings({ ...goal, target: '99' })).toMatchObject({
    status: 'already-reached',
    months: 0,
    yearly: [],
  });
  expect(savings({ ...goal, saved: '0' }).status).toBe('never');
  expect(savings({ ...goal, annualRate: '0' }).status).toBe('never');
  expect(savings({ ...goal, saved: '0', annualRate: '0', monthlyAmount: '0.01' })).toMatchObject({
    status: 'beyond-limit',
    months: null,
    finalBalance: '6.00',
  });
});
test('reject invalid amounts, terms, rates and incomplete rate schedules', () => {
  for (const months of [0, 1.5, 601]) expect(() => compound({ ...base, months })).toThrow('600');
  for (const principal of ['-1', 'Infinity', '1e3', ''])
    expect(() => compound({ ...base, principal })).toThrow();
  expect(() => compound({ ...base, annualRate: '101' })).toThrow();
  expect(() => loan({ ...credit, months: 4, ratePeriods: [...credit.ratePeriods] })).toThrow(
    'cover'
  );
});

test('a rate change every month still pays the loan off in 600 months', () => {
  const result = loan({
    amount: '1000000',
    months: 600,
    method: 'annuity',
    ratePeriods: Array.from({ length: 600 }, (_, i) => ({
      months: 1,
      annualRate: i % 2 ? '6.1234' : '4.5',
    })),
    extraMonthly: '1',
  });
  expect(result.baseline.payments.length).toBe(600);
  expect(result.monthly.at(-1)?.closing).toBe('0.00');
});

test('extra principal shortens the term even across rate changes', () => {
  const mortgage = {
    amount: '500000000',
    digits: 0,
    months: 180,
    method: 'annuity',
    extraPayments: [{ month: 12, amount: '50000000' }],
  } as const;
  function compare(first: string, second: string) {
    return loan({
      ...mortgage,
      extraPayments: [...mortgage.extraPayments],
      ratePeriods: [
        { months: 36, annualRate: first },
        { months: 144, annualRate: second },
      ],
    });
  }
  const fixed = loan({
    ...mortgage,
    extraPayments: [...mortgage.extraPayments],
    ratePeriods: [{ months: 180, annualRate: '7' }],
  });
  const split = compare('7', '7');
  const variable = compare('4', '11');
  expect(fixed.monthsSaved).toBe(27);
  expect(split.monthsSaved).toBe(fixed.monthsSaved);
  expect(new Decimal(split.interestSaved).minus(fixed.interestSaved).abs().lte(27)).toBe(true);
  expect(variable.payments).toEqual(variable.baseline.payments);
  expect(variable).toMatchObject({ monthsSaved: 32, interestSaved: '123654383' });
});

test('a zero rate reset divides the baseline balance over the remaining months', () => {
  const result = loan({
    amount: '1200',
    months: 12,
    method: 'annuity',
    ratePeriods: [
      { months: 6, annualRate: '12' },
      { months: 6, annualRate: '0' },
    ],
  });
  expect(result.payments[1].payment).toBe(new Decimal(result.monthly[6].opening).div(6).toFixed(2));
});

test('quarterly interest compounds at month three before the partial fourth month', () => {
  expect(compound({ ...base, months: 4, compounding: 'quarterly' }).finalBalance).toBe('1040.30');
});

test('annual deposits at the start earn interest in months one and thirteen', () => {
  const result = compound({
    ...base,
    compounding: 'yearly',
    months: 13,
    contribution: { frequency: 'yearly', timing: 'start', amount: '100' },
  });
  expect(result.yearly.map((row) => row.deposits)).toEqual(['100.00', '100.00']);
  expect(result.totalDeposits).toBe('200.00');
  expect(result.finalBalance).toBe('1345.32');
  expect(
    new Decimal(base.principal).plus(result.totalDeposits).plus(result.totalInterest).toFixed(2)
  ).toBe(result.finalBalance);
});

test('savings exclude the opening balance and reconcile when the second deposit reaches the target', () => {
  const result = savings({ saved: '100', monthlyAmount: '10', target: '122.11', annualRate: '12' });
  expect(result).toMatchObject({
    status: 'reached',
    months: 2,
    totalDeposits: '20.00',
    growth: '2.11',
    yearly: [{ deposits: '20.00' }],
  });
  expect(new Decimal(100).plus(result.totalDeposits).plus(result.growth).toFixed(2)).toBe(
    result.finalBalance
  );
});

test('a balance already equal to the target requires no deposits', () => {
  expect(savings({ saved: '100', target: '100', annualRate: '0', months: 1 })).toMatchObject({
    status: 'already-reached',
    months: 0,
    totalDeposits: '0.00',
  });
});

test('growth alone can round up to the target or pass it without a final deposit', () => {
  const goal = { saved: '50', digits: 0, target: '51', annualRate: '12', monthlyAmount: '0' };
  expect(savings(goal)).toMatchObject({ status: 'within-month', finalBalance: '51' });
  expect(savings({ ...goal, annualRate: '48', monthlyAmount: '10' })).toMatchObject({
    finalBalance: '52',
    totalDeposits: '0',
    growth: '2',
  });
});

test('enforce amount, rate, currency, period and extra payment limits', () => {
  const input = { ...credit, ratePeriods: [...credit.ratePeriods] };
  expect(() => loan({ ...input, extraPayments: [{ month: 4, amount: '1' }] })).toThrow(
    'outside term'
  );
  expect(() => loan({ ...input, months: 2 })).toThrow('cover');
  expect(() => loan({ ...input, amount: '0' })).toThrow('positive');
  expect(() => compound({ ...base, digits: 5 })).toThrow();
  expect(() => compound({ ...base, annualRate: '1.12345' })).toThrow();
  expect(() => compound({ ...base, principal: '1'.repeat(129) })).toThrow();
});
