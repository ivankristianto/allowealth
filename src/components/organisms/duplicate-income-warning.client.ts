export function trackDuplicateWarning(): () => void {
  const warning = () => document.querySelector<HTMLDetailsElement>('[data-duplicate-incomes]');
  const before = warning();
  if (!before?.open) return () => {};
  const hadFocus = before.contains(document.activeElement);
  return () => {
    const after = warning();
    if (after) after.open = true;
    if (!hadFocus) return;
    const target =
      after?.querySelector('summary') ??
      document.querySelector<HTMLElement>('[data-recurring-view][aria-current="page"]');
    target?.focus();
  };
}
