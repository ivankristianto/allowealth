import { buildTimeZoneChoice } from '@/lib/utils/timezone-search';

/**
 * Selects `zone`, first adding it if the server spells it differently (Kolkata vs Calcutta).
 * Fires `change` so an enhanced picker shows the new value.
 */
export function selectTimeZoneOption(select: HTMLSelectElement, zone: string): void {
  if (!Array.from(select.options).some((option) => option.value === zone)) {
    const option = select.ownerDocument.createElement('option');
    option.value = zone;
    option.textContent = buildTimeZoneChoice(zone).label;
    select.prepend(option);
  }
  if (select.value === zone) return;
  select.value = zone;
  const EventCtor = select.ownerDocument.defaultView?.Event ?? Event;
  select.dispatchEvent(new EventCtor('change', { bubbles: true }));
}
