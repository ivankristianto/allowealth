import type { APIRoute } from 'astro';
import { auditLogService, workspaceMetaService } from '@/services';
import { errorResponse, getAuthenticatedUser } from '@/lib/api-utils';
import { logError } from '@/lib/logger';

export const GET: APIRoute = async (context) => {
  try {
    const auth = getAuthenticatedUser(context);
    if (!auth.workspaceId) {
      return errorResponse('Workspace context required', 403);
    }

    const chunks = auditLogService.streamCsv(auth.userId, auth.workspaceId);
    const header = await chunks.next();
    const firstRows = await chunks.next();
    const dateStr = await workspaceMetaService.getWorkspaceToday(auth.workspaceId);
    const filename = `security-audit-${dateStr}.csv`;
    const encoder = new TextEncoder();

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`${header.value ?? ''}${firstRows.value ?? ''}`));
      },
      async pull(controller) {
        try {
          const chunk = await chunks.next();
          if (chunk.done) controller.close();
          else controller.enqueue(encoder.encode(chunk.value));
        } catch (error) {
          logError('Audit log export stopped partway', error);
          controller.error(error);
        }
      },
      async cancel() {
        await chunks.return(undefined);
      },
    });

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    logError('Error exporting audit logs', error);
    return errorResponse('Failed to export audit logs', 500);
  }
};
