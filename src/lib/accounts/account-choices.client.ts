function keepChoice(select: HTMLSelectElement, choice: string): void {
  const listed = Array.from(select.options).some((option) => option.value === choice);
  select.value = listed ? choice : (select.options[0]?.value ?? '');
}

export function applyAccountChoices(root: Document, optionsHtml: string): void {
  root
    .querySelectorAll<HTMLTemplateElement>('template[data-entry-account-choices]')
    .forEach((template) => {
      template.innerHTML = optionsHtml;
    });

  const parsed = root.createElement('template');
  parsed.innerHTML = optionsHtml;
  const liquid = Array.from(parsed.content.querySelectorAll<HTMLOptionElement>('option')).filter(
    (option) => option.dataset.liquid === 'true'
  );
  root.querySelectorAll<HTMLSelectElement>('select[data-card-bill-from]').forEach((select) => {
    const choice = select.value;
    select.replaceChildren(...liquid.map((option) => option.cloneNode(true)));
    keepChoice(select, choice);
  });
}

export function fillFromChoices(select: HTMLSelectElement, keepPlaceholder: boolean): void {
  const templateId = select.dataset.entryAccountTemplate;
  const template = templateId ? select.ownerDocument.getElementById(templateId) : null;
  if (!template || template.tagName !== 'TEMPLATE') return;
  const choice = select.value;
  select
    .querySelectorAll(keepPlaceholder ? 'option:not([value=""])' : 'option')
    .forEach((option) => option.remove());
  (template as HTMLTemplateElement).content
    .querySelectorAll('option')
    .forEach((option) => select.append(option.cloneNode(true)));
  keepChoice(select, choice);
}
