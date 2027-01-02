import type { ListedEntryType } from './entry-accounts';

function optionTemplate(select: HTMLSelectElement): HTMLTemplateElement | null {
  const templateId = select.dataset.entryAccountTemplate;
  const template = templateId ? select.ownerDocument.getElementById(templateId) : null;
  return template?.tagName === 'TEMPLATE' ? (template as HTMLTemplateElement) : null;
}

export function showEntryAccounts(
  select: HTMLSelectElement,
  entryType: ListedEntryType,
  recordAccountId = ''
): void {
  const template = optionTemplate(select);
  if (!template) return;

  const choice = recordAccountId || select.value;
  select.querySelectorAll('option:not([value=""])').forEach((option) => option.remove());

  template.content.querySelectorAll<HTMLOptionElement>('option').forEach((option) => {
    const entryTypes = (option.dataset.entryTypes ?? '').split(' ');
    if (entryTypes.includes(entryType) || option.value === recordAccountId) {
      select.append(option.cloneNode(true));
    }
  });

  const choiceListed = Array.from(select.options).some((option) => option.value === choice);
  select.value = choiceListed ? choice : (select.options[0]?.value ?? '');
}
