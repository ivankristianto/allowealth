import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
  validateQuery,
} from '@/lib/api-utils';
import {
  listExchangeRatesQuerySchema,
  upsertExchangeRatesRequestSchema,
  type UpsertExchangeRatesResponse,
} from '@/lib/contracts/fire-analytics';
import { exchangeRateService } from '@/services';

/** GET /api/exchange-rates: stored monthly rates, newest first, with latest and 12-month median per pair. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, listExchangeRatesQuerySchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(await exchangeRateService.list(auth.workspaceId, query.data));
  } catch (error) {
    return routeErrorResponse(error, 'fetch exchange rates');
  }
};

/** POST /api/exchange-rates: insert or replace 1 to 240 rates by pair and month, all or none. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, upsertExchangeRatesRequestSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    const rates = await exchangeRateService.upsertMany(
      auth.workspaceId,
      auth.userId,
      body.data.rates
    );
    const response: UpsertExchangeRatesResponse = { rates };
    return successResponse(response);
  } catch (error) {
    return routeErrorResponse(error, 'save exchange rates');
  }
};
