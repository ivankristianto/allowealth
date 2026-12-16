import type { APIRoute } from 'astro';
import {
  recurringOccurrenceService,
  workspaceMetaService,
  RecurringServiceError,
  ServiceError,
} from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';

function parseYear(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value || '', 10);
  return Number.isFinite(parsed) && parsed >= 2000 && parsed <= 2100 ? parsed : fallback;
}

function parseMonth(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value || '', 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 12 ? parsed : fallback;
}

export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);

    const { year: currentYear, month: currentMonth } =
      await workspaceMetaService.getWorkspaceDateParts(auth.workspaceId);
    const year = parseYear(context.url.searchParams.get('year'), currentYear);
    const month = parseMonth(context.url.searchParams.get('month'), currentMonth);

    const calendarData = await recurringOccurrenceService.getCalendarData(
      auth.workspaceId,
      year,
      month
    );

    return successResponse(calendarData);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }

    if (error instanceof RecurringServiceError || error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }

    return errorResponse('Failed to fetch recurring calendar', 500);
  }
};
