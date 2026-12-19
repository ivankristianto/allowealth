/** Saves the FIRE plan form through PUT /api/settings/fire. */
import { setButtonLoading } from '@/lib/client-utils';
import type { UpdateFireSettingsInput } from '@/lib/contracts/fire-analytics';
import { sendJson } from '@/lib/fire/settings-request.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

/** Empty optional fields become null, so clearing a field clears the stored value. */
export function readFirePlan(data: FormData): UpdateFireSettingsInput {
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const optionalInt = (name: string) => (text(name) === '' ? null : Number(text(name)));
  const plan: UpdateFireSettingsInput = {
    birth_year: optionalInt('birth_year'),
    target_fire_age: optionalInt('target_fire_age'),
    default_real_return_pct: text('default_real_return_pct'),
    primary_swr_pct: text('primary_swr_pct'),
    conservative_swr_pct: text('conservative_swr_pct'),
    emergency_fund_months: Number(text('emergency_fund_months')),
  };
  if (data.has('default_fx_rate')) plan.default_fx_rate = text('default_fx_rate') || null;
  return plan;
}

function initFirePlanForm(): void {
  const form = document.querySelector<HTMLFormElement>('[data-fire-plan-form]');
  if (!form) return;
  const saveButton = form.querySelector<HTMLButtonElement>('[data-fire-plan-save]');
  const errorBox = form.querySelector<HTMLElement>('[data-fire-plan-error]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox?.classList.add('hidden');
    if (!form.reportValidity()) return;

    if (saveButton) setButtonLoading(saveButton, true);
    try {
      await sendJson('/api/settings/fire', 'PUT', readFirePlan(new FormData(form)));
      addToast('FIRE plan saved', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The plan could not be saved.';
      if (errorBox) {
        errorBox.textContent = message;
        errorBox.classList.remove('hidden');
      }
    } finally {
      if (saveButton) setButtonLoading(saveButton, false);
    }
  });
}

onPageReady(initFirePlanForm);
