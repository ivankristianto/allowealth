export function syncNoPermissionsWarning(form: HTMLFormElement): void {
  const warning = form.querySelector<HTMLElement>('[data-oauth-no-permissions]');
  if (!warning) return;
  warning.hidden = form.querySelector('input[data-oauth-permission]:checked') !== null;
}
