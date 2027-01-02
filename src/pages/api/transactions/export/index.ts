import type { APIRoute } from 'astro';
import { transactionService, workspaceMetaService } from '@/services';
import { ServiceError } from '@/services/service-errors';
import { errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import {
  transactionExportFileName,
  transactionExportFilters,
} from '@/lib/transactions/export-filters';

/**
 * GET /api/transactions/export
 * Export transactions to CSV
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const filters = await transactionExportFilters(context.url.searchParams, auth.workspaceId);
    const { csv, count } = await transactionService.exportToCSV(filters);
    const today = await workspaceMetaService.getWorkspaceToday(auth.workspaceId);

    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${transactionExportFileName(filters, today)}"`,
        'X-Transaction-Count': String(count),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    const errorId = logError('Error exporting transactions', error);
    return errorResponse('Failed to export transactions', 500, 'INTERNAL_ERROR', { errorId });
  }
};
