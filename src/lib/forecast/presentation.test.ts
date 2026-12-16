import { describe, expect, it } from 'bun:test';
import type { ForecastChartWindow, ForecastTimelinePoint } from '@/lib/forecast';
import { forecastAmountGroups, forecastChartRanges, forecastPlot } from './presentation';

const sampleTimeline: ForecastTimelinePoint[] = [
  {
    key: '2025-01',
    dateLabel: 'Jan 2025',
    actualBalance: 8_500_000,
    plannedBalance: 8_600_000,
    currentTrajectoryBalance: 8_550_000,
    forecastInterest: 45_000,
    actualNetSavings: 300_000,
    income: 4_000_000,
    expenses: 3_700_000,
  },
  {
    key: '2025-02',
    dateLabel: 'Feb 2025',
    actualBalance: 8_950_000,
    plannedBalance: 9_100_000,
    currentTrajectoryBalance: 9_000_000,
    forecastInterest: 48_000,
    actualNetSavings: 320_000,
    income: 4_100_000,
    expenses: 3_780_000,
  },
  {
    key: '2025-03',
    dateLabel: 'Mar 2025',
    actualBalance: null,
    plannedBalance: 9_650_000,
    currentTrajectoryBalance: 9_420_000,
    forecastInterest: 52_000,
    actualNetSavings: null,
    income: null,
    expenses: null,
  },
];

describe('forecastChartRanges', () => {
  it('limits chart series to the focused chart window', () => {
    const chartWindow: ForecastChartWindow = {
      startIndex: 1,
      endIndex: 2,
      startKey: '2025-02',
      endKey: '2025-03',
      latestActualKey: '2025-02',
    };

    const ranges = forecastChartRanges(sampleTimeline, chartWindow);

    expect(ranges.focused).toEqual(sampleTimeline.slice(1));
    expect(ranges.history).toEqual([sampleTimeline[1]]);
    expect(ranges.projection).toEqual(sampleTimeline.slice(1));
  });

  it('uses the full timeline when no focused chart window is present', () => {
    const chartWindow: ForecastChartWindow = {
      startIndex: 0,
      endIndex: -1,
      startKey: null,
      endKey: null,
      latestActualKey: '2025-02',
    };

    expect(forecastChartRanges(sampleTimeline, chartWindow).focused).toEqual(sampleTimeline);
  });
});

describe('forecastPlot', () => {
  it('keeps negative values and leaves gaps for missing observations', () => {
    const plot = forecastPlot([[12_345_678_901, null, -87_654_321_000]]);
    expect(plot.ticks.at(-1)).toBeLessThan(-87_654_321_000);
    expect(plot.paths[0].match(/M/g)).toHaveLength(2);
    expect(plot.paths[0]).not.toContain('L');
    expect(plot.y(12_345_678_901)).toBeLessThan(plot.y(0));
    expect(plot.y(-87_654_321_000)).toBeGreaterThan(plot.y(0));
  });

  it('centres a single month and gives zero a finite position', () => {
    const plot = forecastPlot([[0], [null]]);
    expect(plot.x(0)).toBe(50);
    expect(plot.y(0)).toBe(100);
    expect(plot.paths[1]).toBe('');
  });
});

describe('forecastAmountGroups', () => {
  it('wraps currency amounts at grouping boundaries without separating the sign or fractional digits', () => {
    expect(forecastAmountGroups('-Rp187.654.321.012,34', 'IDR')).toEqual([
      '-Rp187.',
      '654.',
      '321.',
      '012,34',
    ]);
    expect(forecastAmountGroups('+$1,234,567.89', 'USD')).toEqual(['+$1,', '234,', '567.89']);
  });
});
