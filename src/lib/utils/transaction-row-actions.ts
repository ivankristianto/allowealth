/** The changes a row offers; each names its `data-<action>-transaction` attribute. */
export type RowAction = 'edit' | 'duplicate' | 'delete';

const VERBS: Record<RowAction, string> = {
  edit: 'Edit',
  duplicate: 'Duplicate',
  delete: 'Delete',
};

/** One row action's id attribute and accessible name, wherever its button renders. */
export function rowActionAttributes(
  action: RowAction,
  id: string,
  title: string
): Record<string, string> {
  return {
    [`data-${action}-transaction`]: id,
    'aria-label': `${VERBS[action]} transaction: ${title}`,
  };
}
