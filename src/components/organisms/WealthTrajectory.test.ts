/**
 * WealthTrajectory Tests
 *
 * Verifies the chart series stay within the focused chart window.
 */

import { describe, expect, it } from 'bun:test';
import type { ForecastChartWindow, ForecastTimelinePoint } from '@/lib/forecast';
import { buildWealthTrajectoryChartSeries } from './WealthTrajectory.client';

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

describe('WealthTrajectory chart series builder', () => {
  it('limits chart series to the focused chart window', () => {
    const chartWindow: ForecastChartWindow = {
      startIndex: 1,
      endIndex: 2,
      startKey: '2025-02',
      endKey: '2025-03',
      latestActualKey: '2025-02',
    };

    const series = buildWealthTrajectoryChartSeries(sampleTimeline, chartWindow);

    expect(series.labels).toEqual(['Feb 2025', 'Mar 2025']);
    expect(series.plannedBalance).toEqual([9_100_000, 9_650_000]);
    expect(series.actualBalance).toEqual([8_950_000, null]);
    expect(series.currentTrajectoryBalance).toEqual([9_000_000, 9_420_000]);
  });

  it('uses the full timeline when no focused chart window is present', () => {
    const chartWindow: ForecastChartWindow = {
      startIndex: 0,
      endIndex: -1,
      startKey: null,
      endKey: null,
      latestActualKey: '2025-02',
    };

    const series = buildWealthTrajectoryChartSeries(sampleTimeline, chartWindow);

    expect(series.labels).toEqual(['Jan 2025', 'Feb 2025', 'Mar 2025']);
    expect(series.plannedBalance).toEqual([8_600_000, 9_100_000, 9_650_000]);
  });
});
