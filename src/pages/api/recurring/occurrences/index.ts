import type { APIRoute } from 'astro';
import {
  recurringOccurrenceService,
  workspaceMetaService,
  RecurringServiceError,
  ServiceError,
} from '@/services';
import { getCurrentDateISO } from '@/lib/utils/date';
import { safeParse } from 'valibot';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { occurrenceDueBeforeSchema } from '@/lib/validation/recurring';

type StatusFilter = 'pending' | 'confirmed' | 'skipped' | 'all';

function parseStatusFilter(value: string | null): StatusFilter {
  if (value === 'pending' || value === 'confirmed' || value === 'skipped') return value;
  return 'all';
}

function parseMonth(value: string | null, todayIso: string): string {
  if (value && /^\d{4}-\d{2}$/.test(value)) return value;
  return todayIso.slice(0, 7);
}

export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const perf = context.locals.perf;

    const todayIso = getCurrentDateISO(await workspaceMetaService.getTimezone(auth.workspaceId));
    const month = parseMonth(context.url.searchParams.get('month'), todayIso);
    const status = parseStatusFilter(context.url.searchParams.get('status'));
    const dueWithin = context.url.searchParams.get('due_within') || undefined;
    const dueBeforeParam = context.url.searchParams.get('due_before');
    const dueBefore =
      dueBeforeParam === null ? undefined : safeParse(occurrenceDueBeforeSchema, dueBeforeParam);
    if (dueBefore && !dueBefore.success) {
      const message = dueBefore.issues[0].message;
      return errorResponse(message, 400, 'VALIDATION_ERROR');
    }
    // due_before alone spans every month; with an explicit month both apply.
    const monthFilter = dueBefore && !context.url.searchParams.get('month') ? undefined : month;

    const result = await recurringOccurrenceService.findPending(
      auth.workspaceId,
      {
        month: monthFilter,
        status,
        due_within: dueWithin,
        due_before: dueBefore?.output,
      },
      perf
    );

    return successResponse(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }

    if (error instanceof RecurringServiceError || error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }

    return errorResponse('Failed to fetch recurring occurrences', 500);
  }
};
