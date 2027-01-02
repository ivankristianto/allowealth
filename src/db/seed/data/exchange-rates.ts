import { SEEDER_CONFIG } from '../config';

export const DEMO_PAIR = { base: 'USD', quote: 'IDR' };
export const DEMO_RATES = [
  15890, 15950, 16120, 16240, 16310, 16180, 16090, 16220, 16370, 16450, 16390, 16480,
];

export function hasDemoPair(): boolean {
  return (
    SEEDER_CONFIG.SECONDARY_CURRENCY === DEMO_PAIR.base &&
    SEEDER_CONFIG.PRIMARY_CURRENCY === DEMO_PAIR.quote
  );
}

export function demoRateMonthsAgo(monthsAgo: number): number {
  const index = DEMO_RATES.length - 1 - Math.min(monthsAgo, DEMO_RATES.length - 1);
  return DEMO_RATES[index]!;
}
