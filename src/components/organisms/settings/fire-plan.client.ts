/** Saves the FIRE plan form through PUT /api/settings/fire. */
import { setButtonLoading } from '@/lib/client-utils';
import type { UpdateFireSettingsInput } from '@/lib/contracts/fire-analytics';
import { REAL_RETURN_RANGE, TARGET_AGE_RANGE } from '@/lib/fire/plan-limits';
import { clearErrorsWhenFixed, showFieldErrors } from '@/lib/fire/field-errors.client';
import { validateFirePlan } from '@/lib/fire/form-rules';
import { SettingsRequestError, sendJson } from '@/lib/fire/settings-request.client';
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
  const limits = {
    currentYear: Number(form.dataset.currentYear),
    realReturn: REAL_RETURN_RANGE,
    targetAge: TARGET_AGE_RANGE,
  };

  const valuesOf = (data: FormData) =>
    Object.fromEntries([...data].map(([name, value]) => [name, String(value)]));
  clearErrorsWhenFixed(form, () => validateFirePlan(valuesOf(new FormData(form)), limits));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox?.classList.add('hidden');
    const data = new FormData(form);
    if (showFieldErrors(form, validateFirePlan(valuesOf(data), limits))) return;

    if (saveButton) setButtonLoading(saveButton, true);
    try {
      await sendJson('/api/settings/fire', 'PUT', readFirePlan(data));
      addToast('FIRE plan saved', 'success');
    } catch (error) {
      // The server names the field when it can; anything else goes in the form's own alert
      const fields = error instanceof SettingsRequestError ? error.fields : {};
      if (showFieldErrors(form, fields)) return;
      if (errorBox) {
        errorBox.textContent =
          error instanceof Error ? error.message : 'The plan could not be saved.';
        errorBox.classList.remove('hidden');
      }
    } finally {
      if (saveButton) setButtonLoading(saveButton, false);
    }
  });
}

onPageReady(initFirePlanForm);
