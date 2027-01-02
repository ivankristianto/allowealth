# ADR 014: Recurring Frequency Model & Forecast

## Status

Accepted

## Context

The recurring system originally supported monthly-only recurrence. Users need weekly, quarterly, semi-annual, and annual intervals for bills, bond income, and subscriptions. Users also want a 12-month cash flow forecast showing predicted income and expenses.

## Decision

### Frequency Model

Two-field approach on `recurring_templates`:

- `frequency` (text enum: `weekly` | `monthly`, default `monthly`)
- `interval_count` (integer, default 1)

This combination represents any interval without schema migrations for new frequencies. Weekly intervals derive their day-of-week from `start_date` — no additional column needed.

### Forecast Computation

Forecasts are computed via pure date math, not pre-generated occurrence rows. The `calculateDueDate()` utility is called in a loop for each template to determine which months have occurrences. This avoids database bloat and makes forecast computation stateless. Paused templates are computed from `getPaymentPlans()`, the plan that resuming would save.

### Caching

Forecast data uses a 6-hour TTL (21600s) and is tagged with `CacheTags.workspace(workspaceId)`. All template mutations (create, update, pause, resume, cancel) and occurrence mutations (confirm, skip) invalidate the forecast cache. This is safe because forecast data only changes when templates change. A forecast that includes paused templates also depends on the day, so its cache key has the workspace's date.

### Passive income coverage

`/recurring/forecast`, the Coverage view of Recurring, opens with scheduled passive income against recurring expenses: the last
three months as received, then the current month and the eleven after it. Both sides come from
`ScheduleService.getMonthRange`, which reads `getYear` and `getExpensesYear` for each calendar
year the window touches, so the schedule's one-value cell, its FX rule and its expense dates
apply unchanged. Expenses leave out paused templates and pass-through or forced savings
categories (the FIRE burn rule). Income templates are not counted, so a holding payment recorded
as a transaction, or a template that duplicates a holding, cannot count twice. The page compares
the forward income with the FIRE report's average monthly burn as well. The figures are computed
on read and are not cached.

## Consequences

Positive:

- Flexible frequency model supports current and future interval needs
- No schema migration needed for new intervals (e.g., biweekly)
- Forecast computation is fast (pure arithmetic) and heavily cached
- Existing monthly templates work unchanged (defaults apply)

Tradeoffs:

- Weekly occurrence generation produces more rows than monthly
- Forecast is a projection, not a guarantee (variable amounts differ)
- Cache invalidation scope includes forecast tag on every template mutation

## References

- Design doc: `docs/plans/2026-03-07-recurring-frequency-forecast-design.md`
- Cache architecture: ADR 008 (`docs/architecture/008-cache-abstraction.md`)
- Forecast service: `src/services/recurring-forecast.service.ts`
- Passive income coverage: `src/lib/recurring/passive-coverage.ts`, `ScheduleService.getMonthRange`
- Date calculation: `src/lib/utils/recurring-dates.ts`
