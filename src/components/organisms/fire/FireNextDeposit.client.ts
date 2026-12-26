import { setButtonLoading } from '@/lib/client-utils';
import { DEFAULT_CURRENCY, isValidCurrency } from '@/lib/constants/currency';
import { PROJECTION_DEBOUNCE_MS } from '@/lib/fire/projection-query';
import { sendJson } from '@/lib/fire/settings-request.client';
import {
  TARGET_MIX_CLASSES,
  describeTargetMix,
  parseTargetShare,
  stepTargetShare,
  type TargetMixDraft,
} from '@/lib/fire/target-mix';
import {
  attachAmountFormatter,
  stripAmountFormatting,
  type AmountFormatterHandle,
} from '@/lib/formatting/amount-input';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { AMOUNT_PATTERN } from '@/lib/validation/amount';

const SPLIT_FAILED = 'The split could not be updated.';
const DEPOSIT_INVALID = 'Enter a positive amount of up to 15 digits.';

function init(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-next-deposit]');
  const dialog = root?.querySelector<HTMLDialogElement>('[data-target-mix-dialog]');
  const form = dialog?.querySelector<HTMLFormElement>('[data-target-mix-form]');
  if (!root || !dialog || !form) return;

  const stored = root.dataset.currency ?? '';
  const currency = isValidCurrency(stored) ? stored : DEFAULT_CURRENCY;
  const total = form.querySelector<HTMLElement>('[data-target-mix-total]');
  const totalText = form.querySelector<HTMLElement>('[data-target-mix-total-text]');
  const announcer = form.querySelector<HTMLElement>('[data-target-mix-announce]');
  const errorBox = form.querySelector<HTMLElement>('[data-target-mix-error]');
  const saveButton = form.querySelector<HTMLButtonElement>('[data-target-mix-save]');
  const fields = TARGET_MIX_CLASSES.map((assetClass) => ({
    assetClass,
    input: form.querySelector<HTMLInputElement>(`input[name="${assetClass}"]`)!,
  }));

  const islands = createIslandGroup({
    endpoint: '/api/reports/fire/next-deposit',
    regions: { deposit: {}, split: {} },
    currency: () => currency,
    root,
  });
  let formatter: AmountFormatterHandle | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;

  const depositInput = () => root.querySelector<HTMLInputElement>('input[name="deposit"]');
  const bindDepositInput = (): void => {
    formatter?.cleanup();
    const input = depositInput();
    formatter = input && attachAmountFormatter(input, currency);
  };

  const readDeposit = (): string | null => {
    const input = depositInput();
    if (!input) return null;
    return stripAmountFormatting(input.value, currency).replace(/\.$/, '') || '0';
  };

  const showSplitError = (message: string | null): void => {
    const box = root.querySelector<HTMLElement>('[data-next-deposit-error]');
    const detail = box?.querySelector<HTMLElement>('[data-next-deposit-error-detail]');
    const split = islands.region('split');
    if (!box || !detail || !split) return;
    detail.textContent = message ?? '';
    box.hidden = message === null;
    split.hidden = message !== null;
  };

  const refreshSplit = async (): Promise<void> => {
    const deposit = readDeposit();
    if (deposit === null) return;
    if (!AMOUNT_PATTERN.test(deposit)) {
      islands.abort();
      showSplitError(DEPOSIT_INVALID);
      return;
    }
    try {
      const result = await islands.refresh(new URLSearchParams({ deposit }), {
        regions: ['split'],
        partial: 'split',
      });
      if (result.status === 'rendered') showSplitError(null);
    } catch {
      showSplitError(SPLIT_FAILED);
    }
  };

  const readDraft = (): TargetMixDraft =>
    Object.fromEntries(
      fields.map(({ assetClass, input }) => [assetClass, parseTargetShare(input.value)])
    ) as TargetMixDraft;

  const showTotal = (): ReturnType<typeof describeTargetMix> => {
    const draft = readDraft();
    const status = describeTargetMix(draft);
    if (totalText) totalText.textContent = status.text;
    total?.toggleAttribute('data-complete', status.complete);
    for (const { assetClass, input } of fields) {
      input.setAttribute('aria-invalid', String(draft[assetClass] === null));
    }
    if (errorBox) errorBox.textContent = '';
    return status;
  };

  const save = async (): Promise<void> => {
    const status = showTotal();
    if (!status.complete) {
      if (errorBox) errorBox.textContent = `Not saved. Total: ${status.text}.`;
      (fields.find(({ input }) => input.ariaInvalid === 'true') ?? fields[0]!).input.focus();
      return;
    }
    const targetMix = readDraft();
    setButtonLoading(saveButton, true);
    try {
      await sendJson('/api/settings/fire', 'PUT', { target_mix: targetMix });
    } catch (error) {
      if (errorBox) {
        errorBox.textContent =
          error instanceof Error ? error.message : 'The targets could not be saved.';
      }
      return;
    } finally {
      setButtonLoading(saveButton, false);
    }
    if (signal.aborted) return;

    for (const { input } of fields) input.defaultValue = input.value;
    dialog.close();
    addToast('Target mix saved', 'success');
    clearTimeout(debounce);
    const deposit = readDeposit();
    const params = new URLSearchParams(
      deposit !== null && AMOUNT_PATTERN.test(deposit) ? { deposit } : {}
    );
    try {
      const result = await islands.refresh(params, { partial: 'deposit' });
      if (result.status !== 'rendered') return;
      bindDepositInput();
      root.querySelector<HTMLElement>('[data-target-mix-open]')?.focus({ preventScroll: true });
    } catch {
      if (!signal.aborted) addToast('Reload the page to see the new split.', 'error');
    }
  };

  root.addEventListener('click', (event) => {
    const target = event.target as Element;
    if (target.closest('[data-target-mix-open]')) {
      form.reset();
      showTotal();
      dialog.showModal();
      return;
    }
    if (target.closest('[data-next-deposit-retry]')) {
      void refreshSplit();
      return;
    }
    const step = target.closest<HTMLElement>('[data-target-step]');
    const field = fields.find(({ input }) => input.id === step?.dataset.targetFor);
    if (!step || !field) return;
    field.input.value = String(
      stepTargetShare(field.input.value, step.dataset.targetStep === '1' ? 1 : -1)
    );
    const status = showTotal();
    if (announcer) {
      announcer.textContent = `${field.input.dataset.targetLabel} ${field.input.value}%. Total ${status.text}`;
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target === depositInput()) {
      clearTimeout(debounce);
      debounce = setTimeout(() => void refreshSplit(), PROJECTION_DEBOUNCE_MS);
      return;
    }
    if (!fields.some(({ input }) => input === event.target)) return;
    const status = showTotal();
    if (announcer) announcer.textContent = `Total ${status.text}`;
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save();
  });

  signal.addEventListener('abort', () => {
    clearTimeout(debounce);
    islands.abort();
    formatter?.cleanup();
  });

  bindDepositInput();
}

onPageReady(init);
