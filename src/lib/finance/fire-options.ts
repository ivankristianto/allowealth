import type Decimal from 'decimal.js';
import type { WithdrawalRate } from '@/lib/contracts/fire-analytics';
import type {
  Projection,
  ProjectionInputs,
  ProjectionOptions,
  ProjectionYear,
} from './fire-projection';
import { FinanceDecimal, toDecimal, ZERO } from './money';

const PART_TIME_STEPS = 20;
const MONTHS = 12;

export interface ComparisonChoices {
  stopWorkIndex: number;
  partTimeIncome: string;
  withdrawal: WithdrawalRate;
}

export interface KeepSavingOption {
  index: number | null;
  needed: string;
}

export interface BranchingOption extends KeepSavingOption {
  portfolio: string[];
}

export interface OptionsComparison extends ComparisonChoices {
  keepSaving: KeepSavingOption;
  stopSaving: BranchingOption;
  partTime: BranchingOption;
}

export interface PartTimeIncomeRange {
  min: string;
  max: string;
  step: string;
  value: string;
}

function roundStep(rough: Decimal): Decimal {
  if (rough.lte(1)) return new FinanceDecimal(1);
  const magnitude = new FinanceDecimal(10).pow(rough.log(10).floor());
  const multiple = [1, 2, 5].find((candidate) => magnitude.times(candidate).gte(rough)) ?? 10;
  return magnitude.times(multiple);
}

export function partTimeIncomeRange(annualBurn: string): PartTimeIncomeRange {
  const monthly = FinanceDecimal.max(toDecimal(annualBurn).dividedBy(MONTHS), ZERO);
  const step = roundStep(monthly.dividedBy(PART_TIME_STEPS));
  const steps = FinanceDecimal.max(monthly.dividedBy(step).ceil(), 2);
  return {
    min: step.toFixed(),
    max: steps.times(step).toFixed(),
    step: step.toFixed(),
    value: steps.dividedBy(2).floor().times(step).toFixed(),
  };
}

export function compareOptions(
  inputs: ProjectionInputs,
  options: ProjectionOptions,
  projection: Projection,
  choices: ComparisonChoices
): OptionsComparison {
  const { years } = projection;
  const isPrimary = choices.withdrawal === 'primary';
  const lastIndex = years.length - 1;
  const stopWorkIndex = Math.min(Math.max(choices.stopWorkIndex, 1), lastIndex);
  const growth = toDecimal(options.realReturnPct).dividedBy(100).plus(1);
  const withdrawalRate = toDecimal(
    isPrimary ? inputs.primarySwrPct : inputs.conservativeSwrPct
  ).dividedBy(100);
  const yearlyIncome = toDecimal(choices.partTimeIncome).times(MONTHS);

  const targetOf = (year: ProjectionYear) =>
    isPrimary ? year.targetPrimary : year.targetConservative;
  const notCoveredByIncome = (amount: string) =>
    FinanceDecimal.max(toDecimal(amount).minus(yearlyIncome), ZERO);
  const partTimeNeedOf = (year: ProjectionYear) =>
    notCoveredByIncome(year.annualBurn).dividedBy(withdrawalRate).toFixed(inputs.decimals);

  const growFrom = (
    start: ProjectionYear,
    endIndex: number,
    withdrawnIn: (year: ProjectionYear) => Decimal
  ): string[] => {
    let balance = toDecimal(start.portfolio);
    const later = years.slice(start.index + 1, endIndex + 1).map((year) => {
      balance = FinanceDecimal.max(balance.times(growth).minus(withdrawnIn(year)), ZERO);
      return balance.toFixed(inputs.decimals);
    });
    return [start.portfolio, ...later];
  };
  const growUntouched = (start: ProjectionYear) => growFrom(start, stopWorkIndex, () => ZERO);

  const keepSaving = isPrimary ? projection.reachesPrimary : projection.reachesConservative;
  const stopSavingTarget = targetOf(years[stopWorkIndex]!);
  const stopSaving = years
    .slice(0, stopWorkIndex + 1)
    .find((year) => toDecimal(growUntouched(year).at(-1)!).gte(stopSavingTarget));
  const partTime = years.find((year) => toDecimal(year.portfolio).gte(partTimeNeedOf(year)));

  return {
    ...choices,
    stopWorkIndex,
    keepSaving: {
      index: keepSaving?.index ?? null,
      needed: targetOf(keepSaving ?? years[lastIndex]!),
    },
    stopSaving: {
      index: stopSaving?.index ?? null,
      needed: stopSavingTarget,
      portfolio: stopSaving ? growUntouched(stopSaving) : [],
    },
    partTime: {
      index: partTime?.index ?? null,
      needed: partTimeNeedOf(partTime ?? years[lastIndex]!),
      portfolio: partTime
        ? growFrom(partTime, lastIndex, (year) => notCoveredByIncome(year.spending))
        : [],
    },
  };
}
