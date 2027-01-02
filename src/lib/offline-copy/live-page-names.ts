export const LIVE_EVENTS = {
  periodChange: 'periodChange',
  swipeDelete: 'transaction-swipe-delete',
  longPress: 'transaction-row-long-press',
};

export function stepTarget(step: string, page: number, totalPages: number): number {
  if (step === 'first') return 1;
  if (step === 'last') return totalPages;
  return step === 'next' ? page + 1 : page - 1;
}

export function closeRow(row: HTMLElement): void {
  row
    .querySelector<HTMLElement>(':scope > [data-swipe-content]')
    ?.style.removeProperty('transform');
  row.querySelector<HTMLElement>(':scope > [data-swipe-actions]')?.style.removeProperty('width');
  delete row.dataset.armed;
}
