import { describe, expect, it } from 'bun:test';
import type { OpenPayment } from '@/lib/contracts/schedule';
import { scheduledIncomeCopy } from './open-payments-copy';

const payment = (state: OpenPayment['state']) =>
  ({ state, recordable: state !== 'upcoming' }) as OpenPayment;

describe('scheduledIncomeCopy', () => {
  it('names the window when nothing is open', () => {
    const copy = scheduledIncomeCopy({ current_month: '2030-01', payments: [] });
    expect(copy.empty).toBe('No holding payment is waiting from December to February.');
    expect(copy.nothingYet).toBeNull();
    expect(copy.upcomingFooter).toBeNull();
  });

  it('says nothing can be recorded yet when only next month is open', () => {
    const copy = scheduledIncomeCopy({
      current_month: '2030-05',
      payments: [payment('upcoming'), payment('upcoming')],
    });
    expect(copy.nothingYet).toBe(
      'Nothing to record yet. No payment is waiting for May; June payments can be recorded once they arrive.'
    );
    expect(copy.upcomingLabel).toBe('in June');
    expect(copy.upcomingFooter).toBeNull();
  });

  it('keeps the note away while a payment can be recorded now', () => {
    const copy = scheduledIncomeCopy({
      current_month: '2030-05',
      payments: [payment('overdue'), payment('upcoming')],
    });
    expect(copy.nothingYet).toBeNull();
    expect(copy.upcomingLabel).toBe('in June');
    expect(copy.upcomingFooter).toBe('June payments can be recorded once they arrive.');
  });
});
