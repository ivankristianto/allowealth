import { project } from './growth';
import type { CompoundInput, CompoundResult } from './types';

export function compound(input: CompoundInput): CompoundResult {
  return project(input).result;
}

export function yearlyCompoundResponse(principal: number, rate: number, years: number) {
  const yearlyData: {
    year: number;
    openingBalance: number;
    interest: number;
    closingBalance: number;
  }[] = [];
  let currentBalance = principal;

  for (let year = 1; year <= years; year++) {
    const openingBalance = currentBalance;
    const interest = currentBalance * (rate / 100);
    currentBalance += interest;

    yearlyData.push({
      year,
      openingBalance,
      interest,
      closingBalance: currentBalance,
    });
  }

  const totalInterest = yearlyData.reduce((sum, res) => sum + res.interest, 0);
  const finalBalance = yearlyData[yearlyData.length - 1].closingBalance;

  return { totalInterest, finalBalance, yearlyData };
}
