export function renderTransactionDate(
  form: HTMLFormElement,
  date: string,
  today = form.dataset.today ?? '',
  yesterday = form.dataset.yesterday ?? ''
): void {
  const activePick = !date
    ? null
    : date === today
      ? 'today'
      : date === yesterday
        ? 'yesterday'
        : 'custom';
  const storedDate = form.querySelector<HTMLInputElement>('input[name="transaction_date"]');
  const picker = form.querySelector<HTMLInputElement>('[data-date-custom]');
  if (storedDate) storedDate.value = date;
  if (picker && picker.value !== date) picker.value = date;

  const label = form.querySelector('[data-date-label]');
  if (label) {
    label.textContent =
      activePick === 'custom'
        ? new Date(date + 'T00:00:00').toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
          })
        : 'Other';
  }

  form.querySelectorAll<HTMLElement>('[data-date-pick]').forEach((control) => {
    const active = control.dataset.datePick === activePick;
    control.classList.toggle('button-accent', active);
    control.classList.toggle('text-on-accent', active);
    control.classList.toggle('button-ghost', !active);
    if (control instanceof HTMLButtonElement) control.setAttribute('aria-pressed', String(active));
  });
}
