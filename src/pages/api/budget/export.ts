import type { APIRoute } from 'astro';
import { budgetService, workspaceMetaService } from '@/services';
import { errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { getDatePartsInTimeZone } from '@/lib/utils/date';
import { isValidCurrency } from '@/lib/constants/currency';

/**
 * GET /api/budget/export
 * Export budget overview to CSV
 * Query params: year, month, currency, sort, order
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { url } = context;

    const yearParam = url.searchParams.get('year');
    const monthParam = url.searchParams.get('month');
    const currency = url.searchParams.get('currency') as Currency | null;

    // Default to current month if not specified
    const today = getDatePartsInTimeZone(await workspaceMetaService.getTimezone(auth.workspaceId));
    const year = yearParam ? parseInt(yearParam, 10) : today.year;
    const month = monthParam ? parseInt(monthParam, 10) : today.month;
    const workspaceCurrencyConfig = await workspaceMetaService.getWorkspaceCurrencies(
      auth.workspaceId
    );
    const allowedCurrencies = [
      workspaceCurrencyConfig.primary,
      ...(workspaceCurrencyConfig.secondary ? [workspaceCurrencyConfig.secondary] : []),
    ];
    const selectedCurrency =
      currency && isValidCurrency(currency) && allowedCurrencies.includes(currency)
        ? currency
        : workspaceCurrencyConfig.primary;

    // Validate inputs
    if (isNaN(year) || year < 2000 || year > 2100) {
      return errorResponse('Invalid year parameter', 400);
    }

    if (isNaN(month) || month < 1 || month > 12) {
      return errorResponse('Invalid month parameter', 400);
    }

    if (currency && (!isValidCurrency(currency) || !allowedCurrencies.includes(currency))) {
      return errorResponse('Invalid currency parameter', 400);
    }

    // Generate CSV template
    const csv = await budgetService.exportToCSV(auth.workspaceId, year, month, selectedCurrency);

    // Generate filename with date in budget-YYYY-MM.csv format
    const monthPadded = month.toString().padStart(2, '0');
    const filename = `budget-${year}-${monthPadded}.csv`;

    // Return CSV file
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    logError('Error exporting budget', error);
    return errorResponse('Failed to export budget', 500);
  }
};
