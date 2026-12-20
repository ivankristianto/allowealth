import { buildTimeZoneChoice, isSameTimeZone } from '@/lib/utils/timezone-search';

/**
 * Selects `zone`, reusing the option that spells it differently (Kolkata vs Calcutta), else adding it.
 * Fires `change` so an enhanced picker shows the new value.
 */
export function selectTimeZoneOption(select: HTMLSelectElement, zone: string): void {
  const options = Array.from(select.options);
  let value = options.find((option) => option.value === zone)?.value;
  value ??= options.find((option) => isSameTimeZone(option.value, zone))?.value;
  if (!value) {
    const option = select.ownerDocument.createElement('option');
    option.value = zone;
    option.textContent = buildTimeZoneChoice(zone).label;
    select.prepend(option);
    value = zone;
  }
  if (select.value === value) return;
  select.value = value;
  const EventCtor = select.ownerDocument.defaultView?.Event ?? Event;
  select.dispatchEvent(new EventCtor('change', { bubbles: true }));
}
