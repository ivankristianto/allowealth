import type { UpcomingCardBill } from '@/lib/recurring/card-bills';

export type BalanceSide = 'from' | 'to';

export type AnsweredForm = HTMLFormElement & { includedIn?: BalanceSide[] };

const workspaceToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: document.body.dataset.workspaceTimezone || undefined,
  }).format();

export interface SideAccount {
  side: BalanceSide;
  id: string;
  name: string;
  recordedOn: string | null;
  isCard: boolean;
}

export interface SameDayOptions {
  day: string;
  canChoose: boolean;
  includedByDefault?: (account: SideAccount) => boolean;
  staysCounted?: (account: SideAccount) => boolean;
}

function sideAccountOf(
  side: BalanceSide,
  option: HTMLOptionElement | null | undefined
): SideAccount | null {
  if (!option?.value) return null;
  return {
    side,
    id: option.value,
    name: option.textContent?.trim() ?? '',
    recordedOn: option.dataset.balanceRecordedOn || null,
    isCard: option.dataset.card === 'true',
  };
}

const readableDay = (isoDay: string) =>
  new Date(`${isoDay}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function countedCards(
  accounts: SideAccount[],
  { day, canChoose, staysCounted }: SameDayOptions
): SideAccount[] {
  return accounts
    .filter((account) => !staysCounted?.(account))
    .filter(
      ({ isCard, recordedOn }) =>
        isCard && recordedOn !== null && (canChoose ? recordedOn > day : recordedOn >= day)
    );
}

function countedNote({ name, recordedOn }: SideAccount, canChoose: boolean): string {
  const day = readableDay(recordedOn!);
  return canChoose
    ? `What you owe on ${name} stays the same: the balance you entered for ${day} already includes this.`
    : `If the balance you entered for ${day} on ${name} already includes this, what you owe stays the same.`;
}

export function syncSameDayBalances(
  form: HTMLFormElement,
  accounts: ReadonlyArray<SideAccount | null>,
  options: SameDayOptions
): void {
  const chosen = accounts.filter((account) => account !== null);
  const counted = countedCards(chosen, options);
  const note = form.querySelector<HTMLElement>('[data-balance-counted]');
  if (note) {
    note.textContent = counted.map((card) => countedNote(card, options.canChoose)).join(' ');
    note.hidden = counted.length === 0;
  }
  showQuestion(form, chosen, options);
  const ticked = sidesAlreadyIncluding(form);
  const shown = options.canChoose ? counted.map(({ side }) => side) : [];
  (form as AnsweredForm).includedIn =
    ticked || shown.length > 0 ? [...(ticked ?? []), ...shown] : undefined;
}

function showQuestion(form: HTMLFormElement, chosen: SideAccount[], options: SameDayOptions): void {
  const group = form.querySelector<HTMLElement>('[data-same-day-balances]');
  if (!group) return;

  const asked = options.canChoose
    ? chosen.filter((account) => account.recordedOn === options.day)
    : [];
  group.hidden = asked.length === 0;
  group.querySelectorAll<HTMLElement>('[data-balance-side]').forEach((row) => {
    const account = asked.find(({ side }) => side === row.dataset.balanceSide);
    const box = row.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const label = row.querySelector<HTMLElement>('[data-balance-label]');
    row.hidden = account === undefined;
    if (!box || row.dataset.accountId === (account?.id ?? '')) return;
    row.dataset.accountId = account?.id ?? '';
    box.checked = account !== undefined && (options.includedByDefault?.(account) ?? false);
    if (label) label.textContent = account ? `${account.name} already includes it` : '';
  });
}

export function forgetSameDayChoices(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLElement>('[data-balance-side]').forEach((row) => {
    delete row.dataset.accountId;
  });
}

function sidesAlreadyIncluding(form: HTMLFormElement): BalanceSide[] | undefined {
  const rows = Array.from(
    form.querySelectorAll<HTMLElement>('[data-same-day-balances]:not([hidden]) [data-balance-side]')
  ).filter((row) => !row.hidden);
  if (rows.length === 0) return undefined;
  return rows
    .filter((row) => row.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
    .map((row) => row.dataset.balanceSide as BalanceSide);
}

interface SavedChoice {
  transferId: string;
  date: string;
  included: string[];
  changed: string[];
  failed: boolean;
}

const savedChoices = new WeakMap<HTMLFormElement, SavedChoice>();
const watched = new WeakSet<HTMLFormElement>();

const selected = (select: HTMLSelectElement | null) => select?.options[select.selectedIndex];

function syncTransfer(form: HTMLFormElement): void {
  const isEdit = form.dataset.mode === 'edit';
  const saved = isEdit ? savedChoices.get(form) : undefined;
  const sides = [
    sideAccountOf('from', selected(form.querySelector('[data-transfer-from-select]'))),
    sideAccountOf('to', selected(form.querySelector('[data-transfer-to-select]'))),
  ].map((side) => (!isEdit || side?.isCard ? side : null));
  const date = form.querySelector<HTMLInputElement>('input[name="transactionDate"]')?.value;
  const isKnown = !isEdit || (saved !== undefined && !saved.failed);
  syncSameDayBalances(form, isKnown ? sides : [], {
    day: (isEdit && date) || workspaceToday(),
    canChoose: true,
    includedByDefault: ({ id }) => saved?.included.includes(id) ?? false,
    staysCounted: ({ id, recordedOn }) =>
      saved !== undefined &&
      saved.changed.includes(id) &&
      recordedOn !== null &&
      saved.date <= recordedOn,
  });
  const note = form.querySelector<HTMLElement>('[data-balance-counted]');
  if (!note || !saved?.failed || !sides.some((side) => side?.recordedOn)) return;
  note.textContent =
    'Could not check whether the card balance already includes this. Saving keeps it as it is.';
  note.hidden = false;
}

async function loadSavedChoice(form: HTMLFormElement, transferId: string): Promise<void> {
  const choice = { transferId, date: '', included: [], changed: [], failed: false };
  try {
    const response = await fetch(`/api/accounts/transfer/${transferId}`);
    const { data } = await response.json();
    if (!response.ok) throw new Error('No saved answer');
    const accounts = { from: data.fromAccountId, to: data.toAccountId };
    const idsWhere = (isIncluded: boolean) =>
      (['from', 'to'] as const)
        .filter((side) => data.alreadyIncludedIn.includes(side) === isIncluded)
        .map((side) => accounts[side]);
    Object.assign(choice, {
      date: data.transactionDate,
      included: idsWhere(true),
      changed: idsWhere(false),
    });
  } catch {
    choice.failed = true;
  }
  if (form.dataset.transactionId !== transferId || form.dataset.mode !== 'edit') return;
  savedChoices.set(form, choice);
  syncTransfer(form);
}

function watchTransfer(form: HTMLFormElement): void {
  let editing = '';
  const sync = () => {
    const transferId = form.dataset.mode === 'edit' ? (form.dataset.transactionId ?? '') : '';
    if (transferId !== editing) {
      editing = transferId;
      savedChoices.delete(form);
      forgetSameDayChoices(form);
      if (transferId) void loadSavedChoice(form, transferId);
    }
    syncTransfer(form);
  };
  form.addEventListener('change', sync);
  form.querySelector('[data-transfer-swap]')?.addEventListener('click', sync);
  form.addEventListener('form:reset-state-changed', () => {
    editing = '';
    forgetSameDayChoices(form);
  });
  sync();
}

function listCardsLast(select: HTMLSelectElement): void {
  const choice = select.value;
  const cards = Array.from(select.options).filter((option) => option.dataset.card === 'true');
  const last = Array.from(select.options).slice(-cards.length);
  if (cards.every((card, index) => card === last[index])) return;
  select.append(...cards);
  select.value = choice;
}

function watchRefund(form: HTMLFormElement): void {
  const select = form.querySelector<HTMLSelectElement>('select[name="account_id"]');
  const input = form.querySelector<HTMLInputElement>('input[name="account_id"]');
  const note = form.querySelector<HTMLElement>('[data-card-refund-note]');
  const choices = form.querySelector<HTMLTemplateElement>('template[data-entry-account-choices]');
  let chosen = select?.value;
  const sync = () => {
    chosen = select?.value;
    const id = select?.value ?? input?.value;
    const options = Array.from(choices?.content.querySelectorAll('option') ?? []);
    const account = sideAccountOf(
      'from',
      options.find((option) => option.value === id)
    );
    const card = account?.isCard ? account : null;
    if (note) note.hidden = card === null;
    syncSameDayBalances(form, [card], {
      day:
        form.querySelector<HTMLInputElement>('input[name="transaction_date"]')?.value ||
        workspaceToday(),
      canChoose: form.dataset.mode !== 'edit',
    });
  };
  const startOver = () => {
    forgetSameDayChoices(form);
    sync();
  };
  form.addEventListener('change', sync);
  form.addEventListener('click', sync);
  form.addEventListener('form:reset-state-changed', () => {
    const isCard = (option: HTMLOptionElement | undefined) => option?.dataset.card === 'true';
    const other = Array.from(select?.options ?? []).find((option) => !isCard(option));
    if (select && other && select.value !== chosen && isCard(selected(select))) {
      select.value = other.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    startOver();
  });
  form.addEventListener('transaction-submitted', startOver);
  if (select) {
    const reorder = () => {
      listCardsLast(select);
      sync();
    };
    new MutationObserver(reorder).observe(select, { childList: true });
    reorder();
  }
  sync();
}

function watchPay(form: HTMLFormElement): void {
  const from = form.querySelector<HTMLSelectElement>('[data-card-bill-from]');
  const sync = () => {
    if (!form.dataset.bill) return;
    const bill = JSON.parse(form.dataset.bill) as UpcomingCardBill;
    const card = {
      side: 'to' as const,
      id: bill.accountId,
      name: bill.accountName,
      recordedOn: bill.balanceRecordedOn,
      isCard: true,
    };
    syncSameDayBalances(form, [sideAccountOf('from', selected(from)), card], {
      day: workspaceToday(),
      canChoose: true,
    });
  };
  form.addEventListener('change', sync);
  form.closest('dialog')?.addEventListener('close', () => forgetSameDayChoices(form));
  new MutationObserver(sync).observe(form, { attributeFilter: ['data-bill'] });
  sync();
}

export function watchForms(): void {
  const watch = (selector: string, start: (form: HTMLFormElement) => void) =>
    document.querySelectorAll<HTMLFormElement>(selector).forEach((form) => {
      if (watched.has(form)) return;
      watched.add(form);
      start(form);
    });
  watch('[data-transfer-form]', watchTransfer);
  watch('form[data-transaction-form][data-type="income"]', watchRefund);
  watch('[data-card-bill-pay-form]', watchPay);
}
