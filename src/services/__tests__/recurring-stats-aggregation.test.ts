import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { RecurringOccurrenceService } from '@/services/recurring-occurrence.service';
import { createMockDatabase, resetMockDatabase } from '@/services/test-helpers/mocks';
import { resetCacheManager } from '@/lib/cache';

describe('Recurring stats aggregation regression', () => {
  let mockDb: ReturnType<typeof createMockDatabase>;
  let recurringOccurrenceService: RecurringOccurrenceService;

  beforeEach(() => {
    resetCacheManager();
    mockDb = createMockDatabase();
    recurringOccurrenceService = new RecurringOccurrenceService(mockDb);
    resetMockDatabase(mockDb);
  });

  it('computes recurring stats via aggregate queries, not full-row findMany loads', async () => {
    let callIndex = 0;
    (mockDb.select as any).mockImplementation(() => {
      callIndex += 1;
      if (callIndex === 1) {
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() => ({
                groupBy: mock(() =>
                  Promise.resolve([
                    {
                      currency: 'IDR',
                      amount: '0',
                      pending_count: 0,
                      overdue_count: 0,
                    },
                  ])
                ),
              })),
            })),
          })),
        };
      }

      return {
        from: mock(() => ({
          where: mock(() => Promise.resolve([{ count: 0 }])),
        })),
      };
    });

    await recurringOccurrenceService.getStats('ws-1');

    expect(mockDb.query.recurringOccurrences.findMany).not.toHaveBeenCalled();
    expect(mockDb.select).toHaveBeenCalled();
  });
});
