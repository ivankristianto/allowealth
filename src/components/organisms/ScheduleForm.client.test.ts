import { describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { whileWorking } from './ScheduleForm.client';

describe('whileWorking', () => {
  const dom = useHappyDom('<button type="button">Link</button>');
  const target = () =>
    dom.window().document.querySelector('button') as unknown as HTMLButtonElement;

  test('a press shows work at once, runs once, and gives the button and its focus back', async () => {
    const button = target();
    let finish = () => {};
    let runs = 0;
    const work = () =>
      new Promise<void>((resolve) => {
        runs += 1;
        finish = resolve;
      });
    button.focus();
    const pressed = whileWorking(button, work);
    expect(button.disabled).toBe(true);
    expect(button.textContent).not.toContain('Link');
    button.blur();

    await whileWorking(button, work);
    expect(runs).toBe(1);

    finish();
    await pressed;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Link');
    expect(document.activeElement as unknown).toBe(button);
  });

  test('the button comes back when the work fails', async () => {
    const button = target();
    const failed = whileWorking(button, () => Promise.reject(new Error('offline')));
    await expect(failed).rejects.toThrow('offline');
    expect(button.disabled).toBe(false);
  });
});
