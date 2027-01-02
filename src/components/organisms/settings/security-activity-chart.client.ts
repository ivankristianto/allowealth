import { onPageReady } from '@/lib/page-lifecycle.client';

export function dayIndexAt(x: number, left: number, width: number, days: number): number {
  if (width <= 0) return days - 1;
  return Math.min(days - 1, Math.max(0, Math.floor(((x - left) / width) * days)));
}

onPageReady(() => {
  const chart = document.querySelector<HTMLElement>('[data-activity-chart]');
  const input = chart?.querySelector<HTMLInputElement>('[data-activity-day-input]');
  const readout = document.querySelector<HTMLElement>('[data-activity-readout]');
  if (!chart || !input || !readout) return;
  const days = [...chart.querySelectorAll<HTMLElement>('[data-activity-day]')];

  const select = (index: number) => {
    const text = days[index].dataset.readout ?? '';
    days.forEach((day, position) => day.toggleAttribute('data-selected', position === index));
    input.value = String(index);
    input.setAttribute('aria-valuetext', text);
    readout.textContent = text;
  };
  const selectUnder = (event: PointerEvent) => {
    const { left, width } = chart.getBoundingClientRect();
    select(dayIndexAt(event.clientX, left, width, days.length));
  };

  input.addEventListener('input', () => select(Number(input.value)));
  chart.addEventListener('pointerdown', selectUnder);
  chart.addEventListener('pointermove', selectUnder);
});
