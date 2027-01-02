const OPERATIONS: Record<string, string> = {
  'POST /api/transactions': 'transaction.create',
  'PUT /api/transactions/[id]': 'transaction.update',
  'DELETE /api/transactions/[id]': 'transaction.delete',
  'POST /api/transactions/bulk': 'transaction.bulk_change',
  'POST /api/accounts/transfer': 'transfer.create',
  'PUT /api/accounts/transfer/[id]': 'transfer.update',
  'POST /api/accounts/[id]/balance': 'account.update_balance',
};

const TOOL_OPERATIONS: Record<string, string> = {
  add_expense: 'transaction.create',
  add_income: 'transaction.create',
};

export const UNKNOWN_TOOL = 'unknown';
export const OTHER_TOOL_OPERATION = 'mcp.call';

export function toolOperationOf(tool: string): string {
  return Object.hasOwn(TOOL_OPERATIONS, tool) ? TOOL_OPERATIONS[tool] : OTHER_TOOL_OPERATION;
}

export function operationOf(method: string, route: string): string | undefined {
  return OPERATIONS[`${method} ${route}`];
}
