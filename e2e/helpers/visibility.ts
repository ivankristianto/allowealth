import { expect, type Locator } from '@playwright/test';

export async function expectReadable(target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const at = (y: number) => document.elementFromPoint(box.left + 4, y);
        return [box.top + 2, box.bottom - 2].every((y) => element.contains(at(y)));
      })
    )
    .toBe(true);
}
