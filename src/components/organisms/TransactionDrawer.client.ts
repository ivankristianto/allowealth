import { animate } from 'motion/mini';
import { prefersReducedMotion } from '@/lib/animations/draw-on-view.client';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { CURRENCY_META, DEFAULT_CURRENCY } from '@/lib/constants/currency';
import type { Currency } from '@/lib/constants/currency';
import { renderTransactionDate } from '@/lib/ui/transaction-date.client';
import { showEntryAccounts } from '@/lib/accounts/entry-account-options.client';
import {
  editTransfer,
  initTransferForm,
  prefillTransfer,
  reloadTransferChoices,
  resetTransferForm,
  type TransferPrefill,
} from '@/components/molecules/TransferEntryForm.client';
import type { TransferFormData } from '@/lib/types/transaction';
import { applyAccountChoices } from '@/lib/accounts/account-choices.client';
import { ACCOUNTS_CHANGED } from '@/lib/accounts/accounts-changed.client';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';
import { addToast } from '@/lib/stores/toastStore';

type TransactionType = 'expense' | 'income';
type DrawerTab = TransactionType | 'transfer';

interface SubmittedTransaction {
  type: TransactionType;
  title?: string;
  description?: string;
  transaction_date: string;
  category_id: string;
  amount: string | number;
  currency?: string;
}

interface OpenDrawerDetail extends TransferPrefill {
  type?: DrawerTab;
}

interface EditDrawerDetail {
  id: string;
  type: TransactionType;
  title?: string;
  description?: string;
  amount?: string | number;
  currency?: string;
  category_id?: string;
  account_id?: string;
  transaction_date?: string;
  /** Prefill from this transaction but save a new one (the row sheet's Duplicate) */
  duplicate?: boolean;
}

const ACTIVE_TAB_CLASSES = ['bg-surface', 'shadow-sm', 'text-ink', 'font-bold'] as const;
const INACTIVE_TAB_CLASSES = ['bg-transparent', 'text-ink/70', 'font-medium'] as const;
let controller: AbortController | null = null;

function initTransactionDrawer(): void {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const drawerEl = document.getElementById('transaction-drawer');
  if (!(drawerEl instanceof HTMLElement)) return;
  // Typed binding so the hoisted helper functions below see a non-null drawer.
  const drawer: HTMLElement = drawerEl;

  const tabs = (['expense', 'income', 'transfer'] as const).map((type) => ({
    type,
    button: drawer.querySelector<HTMLButtonElement>(`[data-tab="${type}"]`),
    panel: document.getElementById(`drawer-${type}-form`),
  }));
  if (tabs.some((tab) => !tab.button || !tab.panel)) return;

  const setActiveTab = (type: DrawerTab): void => {
    for (const tab of tabs) {
      const active = tab.type === type;
      tab.button?.classList.remove(
        ...(active ? [...INACTIVE_TAB_CLASSES, 'bg-surface-strong'] : ACTIVE_TAB_CLASSES)
      );
      tab.button?.classList.add(...(active ? ACTIVE_TAB_CLASSES : INACTIVE_TAB_CLASSES));
      tab.button?.setAttribute('aria-selected', String(active));
      tab.button?.setAttribute('tabindex', active ? '0' : '-1');
      tab.panel?.classList.toggle('hidden', !active);
      tab.panel?.setAttribute('aria-hidden', String(!active));
    }
  };

  for (const tab of tabs) {
    tab.button?.addEventListener('click', () => setActiveTab(tab.type), { signal });
  }

  drawer.querySelector('[role="tablist"]')?.addEventListener(
    'keydown',
    (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return;
      const index = tabs.findIndex((tab) => tab.button === event.target);
      const moves: Record<string, number> = {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        Home: 0,
        End: tabs.length - 1,
      };
      if (index < 0 || !(event.key in moves)) return;
      event.preventDefault();
      const next = tabs[(moves[event.key] + tabs.length) % tabs.length];
      setActiveTab(next.type);
      next.button?.focus();
    },
    { signal }
  );

  const transferForm = drawer.querySelector<HTMLFormElement>('[data-transfer-form]');

  const reloadAccountChoices = async (): Promise<void> => {
    try {
      const currency =
        drawer.querySelector<HTMLElement>('[data-active-currency]')?.dataset.activeCurrency;
      const options = await fetchPartial('/api/entry-accounts', {
        params: currency ? { currency } : {},
        signal,
      });
      applyAccountChoices(document, options);
    } catch (error) {
      if (signal.aborted) return;
      addToast(error instanceof Error ? error.message : 'Failed to load accounts', 'error');
      return;
    }
    drawer.querySelectorAll<HTMLFormElement>('form[data-transaction-form]').forEach((form) => {
      const select = form.querySelector<HTMLSelectElement>('select[name="account_id"]');
      if (select) showEntryAccounts(select, form.dataset.type === 'income' ? 'income' : 'expense');
    });
    if (transferForm) reloadTransferChoices(transferForm);
  };
  document.addEventListener(ACCOUNTS_CHANGED, () => void reloadAccountChoices(), { signal });

  const listsAccount = (id: string | undefined) =>
    !id ||
    Boolean(transferForm?.querySelector(`[data-transfer-from-select] option[value="${id}"]`));

  if (transferForm) {
    initTransferForm(transferForm, signal, () => {
      hasSubmittedInSession = false;
      drawer.dispatchEvent(new CustomEvent('drawer:close'));
      document.dispatchEvent(new CustomEvent('transactions-changed'));
    });
  }

  const list = document.getElementById('drawer-recent-list') as HTMLUListElement | null;
  const recentSection = drawer.querySelector<HTMLElement>('[data-recent-section]');
  const countBadge = document.getElementById('session-count');
  const sessionSummary = document.getElementById('session-summary');
  const expenseIconTemplate = document.getElementById('icon-expense');
  const incomeIconTemplate = document.getElementById('icon-income');

  let sessionCount = 0;
  let isEditMode = false;
  const sessionTotals: Record<string, number> = {};
  let hasSubmittedInSession = false;

  const formatMoney = (amount: number | string, currency: string = DEFAULT_CURRENCY): string => {
    return formatCurrency(Number(amount), currency);
  };

  const syncRecentSection = (): void => {
    recentSection?.classList.toggle('hidden', isEditMode || sessionCount === 0);
  };

  const updateSessionSummary = (): void => {
    syncRecentSection();
    if (!sessionSummary || !countBadge) return;
    countBadge.textContent = String(sessionCount);
    if (sessionCount > 0) {
      const currencies = Object.keys(sessionTotals);
      const totalStr = currencies.map((cur) => formatMoney(sessionTotals[cur], cur)).join(' + ');
      sessionSummary.textContent = `${sessionCount} item${sessionCount !== 1 ? 's' : ''} · ${totalStr}`;
    } else {
      countBadge.textContent = '0';
      sessionSummary.textContent = '0 items';
    }
  };

  const resetSessionState = (): void => {
    if (!list || !countBadge) return;
    sessionCount = 0;
    for (const key of Object.keys(sessionTotals)) delete sessionTotals[key];
    updateSessionSummary();
    list.innerHTML = '';
  };

  const refreshOnceClosed = (): void => {
    if (drawer.classList.contains('drawer-open')) hasSubmittedInSession = true;
    else document.dispatchEvent(new CustomEvent('transactions-changed'));
  };

  const forms = drawer.querySelectorAll('form[data-bulk="true"]');
  forms.forEach((form) => {
    const handleTransactionSubmitted = (event: Event): void => {
      const customEvent = event as CustomEvent<SubmittedTransaction>;
      const data = customEvent.detail;

      if (!list || !countBadge) return;

      const template = data.type === 'expense' ? expenseIconTemplate : incomeIconTemplate;
      if (!(template instanceof HTMLTemplateElement)) return;
      const iconClone = template.content.cloneNode(true);

      const li = document.createElement('li');
      li.className =
        'bg-surface rounded-lg border border-edge-subtle p-2 flex items-center justify-between gap-2 overflow-hidden';

      const contentDiv = document.createElement('div');
      contentDiv.className = 'flex items-center gap-2 min-w-0 flex-1';

      const iconContainer = document.createElement('div');
      iconContainer.appendChild(iconClone);
      contentDiv.appendChild(iconContainer);

      const detailsDiv = document.createElement('div');
      detailsDiv.className = 'min-w-0 flex-1';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'font-semibold text-xs text-primary truncate';
      titleDiv.textContent = data.description || data.title || '';

      const metaDiv = document.createElement('div');
      metaDiv.className = 'text-xs text-ink-muted/60 font-medium';

      const apiCategory = (data as unknown as Record<string, unknown>).category as
        { id: string; name: string } | null | undefined;
      let categoryLabel = apiCategory?.name;
      if (!categoryLabel) {
        const categorySelect = form.querySelector(
          'select[name="category_id"]'
        ) as HTMLSelectElement | null;
        const catId = data.category_id || (apiCategory?.id ?? '');
        const categoryOption = categorySelect?.querySelector(
          `option[value="${catId}"]`
        ) as HTMLOptionElement | null;
        categoryLabel = categoryOption?.textContent || catId || '';
      }

      const dateStr = data.transaction_date;
      // Parse as local date to avoid timezone shift (UTC midnight → previous day in UTC- zones)
      let formattedDate = '';
      if (dateStr) {
        const str = String(dateStr).split('T')[0];
        const [y, m, d] = str.split('-').map(Number);
        formattedDate = new Date(y, m - 1, d).toLocaleDateString();
      }
      metaDiv.textContent = `${formattedDate} · ${categoryLabel}`;

      detailsDiv.append(titleDiv, metaDiv);
      contentDiv.appendChild(detailsDiv);
      li.appendChild(contentDiv);

      const amountDiv = document.createElement('div');
      amountDiv.className = `font-bold text-xs whitespace-nowrap ${data.type === 'expense' ? 'text-danger' : 'text-success'}`;
      amountDiv.innerText = `${data.type === 'expense' ? '-' : '+'} ${formatMoney(data.amount, data.currency)}`;
      li.appendChild(amountDiv);

      list.insertBefore(li, list.firstChild);
      if (!prefersReducedMotion()) {
        animate(
          li,
          { opacity: [0, 1], transform: ['translateX(20px)', 'none'], height: [0, 'auto'] },
          { duration: 0.4, ease: 'easeOut' }
        );
      }

      sessionCount += 1;
      const cur = data.currency || DEFAULT_CURRENCY;
      sessionTotals[cur] = (sessionTotals[cur] || 0) + (Number(data.amount) || 0);
      hasSubmittedInSession = true;
      updateSessionSummary();
    };

    form.addEventListener('transaction-submitted', handleTransactionSubmitted, { signal });
    form.addEventListener('transaction-unconfirmed', refreshOnceClosed, { signal });
  });
  transferForm?.addEventListener('transaction-unconfirmed', refreshOnceClosed, { signal });

  drawer.addEventListener(
    'drawer:open',
    () => void import('@/lib/accounts/start-entry-balances.client'),
    { signal }
  );

  // Open drawer in create mode
  document.addEventListener(
    'open-transaction-drawer',
    ((event: CustomEvent<OpenDrawerDetail>) => {
      resetEditMode();
      const detail = event.detail ?? {};
      if (detail.type) setActiveTab(detail.type);
      if (detail.type === 'transfer' && transferForm) {
        const prefill = () => prefillTransfer(transferForm, detail);
        if (listsAccount(detail.fromAccountId) && listsAccount(detail.toAccountId)) prefill();
        else void reloadAccountChoices().then(prefill);
      }
      drawer.dispatchEvent(new CustomEvent('drawer:open'));
    }) as EventListener,
    { signal }
  );

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const trigger = target?.closest<HTMLElement>('[data-transfer-to], [data-transfer-from]');
      if (!trigger) return;
      event.preventDefault();
      document.dispatchEvent(
        new CustomEvent<OpenDrawerDetail>('open-transaction-drawer', {
          detail: {
            type: 'transfer',
            toAccountId: trigger.dataset.transferTo,
            fromAccountId: trigger.dataset.transferFrom,
          },
        })
      );
    },
    { signal }
  );

  document.addEventListener(
    'edit-transfer-drawer',
    ((event: CustomEvent<TransferFormData>) => {
      const detail = event.detail;
      if (!detail?.id || !transferForm) return;
      setActiveTab('transfer');
      drawer.querySelector('[role="tablist"]')?.classList.add('hidden');
      isEditMode = true;
      syncRecentSection();
      const edit = () => editTransfer(transferForm, detail);
      if (listsAccount(detail.account_id) && listsAccount(detail.to_account_id)) edit();
      else void reloadAccountChoices().then(edit);
      const titleEl = drawer.querySelector('[id$="-title"]');
      if (titleEl) titleEl.textContent = detail.to_amount ? 'Edit Exchange' : 'Edit Transfer';
      drawer.dispatchEvent(new CustomEvent('drawer:open'));
    }) as EventListener,
    { signal }
  );

  // Open drawer in edit mode with transaction data
  document.addEventListener(
    'edit-transaction-drawer',
    ((event: CustomEvent<EditDrawerDetail>) => {
      const detail: EditDrawerDetail = event.detail;
      if (!detail?.id) return;

      const type: TransactionType = detail.type === 'income' ? 'income' : 'expense';
      setActiveTab(type);

      // Hide tabs and recent items for edit mode
      const tabContainer: HTMLElement | null = drawer.querySelector('[role="tablist"]');
      if (tabContainer) tabContainer.classList.add('hidden');
      isEditMode = true;
      syncRecentSection();

      // Get the active form
      const formContainer = tabs.find((tab) => tab.type === type)?.panel;
      const form = formContainer?.querySelector(
        'form[data-transaction-form]'
      ) as HTMLFormElement | null;
      if (!form) return;

      const isDuplicate = detail.duplicate === true;
      form.dataset.mode = isDuplicate ? 'create' : 'edit';
      form.dataset.transactionId = isDuplicate ? '' : detail.id;
      delete form.dataset.entryId;

      // Populate form fields
      const setInput = (name: string, value: string | number | null | undefined): void => {
        const input = form.querySelector(`[name="${name}"]`) as
          HTMLInputElement | HTMLSelectElement | null;
        if (input) {
          input.value = value == null ? '' : String(value);
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      };

      setInput('title', detail.title ?? detail.description ?? '');
      setInput('amount', detail.amount ?? '');
      setInput('currency', detail.currency ?? DEFAULT_CURRENCY);
      setInput('category_id', detail.category_id ?? '');
      const accountSelect = form.querySelector<HTMLSelectElement>('select[name="account_id"]');
      const accountId = detail.account_id ?? '';
      if (accountSelect) {
        showEntryAccounts(accountSelect, type, isDuplicate ? '' : accountId);
        const accountListed = Array.from(accountSelect.options).some(
          (option) => option.value === accountId
        );
        if (accountListed) setInput('account_id', accountId);
        else accountSelect.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        setInput('account_id', accountId);
      }
      setInput('transaction_date', detail.transaction_date ?? '');

      // Update category chip active state
      if (detail.category_id) {
        const chips = form.querySelectorAll<HTMLButtonElement>('[data-category-chip]');
        // Auto-expand overflow if selected category is hidden
        const overflowChips = form.querySelectorAll<HTMLButtonElement>('[data-category-overflow]');
        const isOverflow = Array.from(overflowChips).some(
          (c) => c.dataset.categoryChip === detail.category_id
        );
        if (isOverflow) {
          overflowChips.forEach((chip) => chip.classList.remove('hidden'));
          const catToggle = form.querySelector(
            '[data-category-toggle]'
          ) as HTMLButtonElement | null;
          if (catToggle) {
            catToggle.setAttribute('aria-expanded', 'true');
            catToggle.textContent = 'Less';
          }
        }
        chips.forEach((chip) => {
          const isActive = chip.dataset.categoryChip === detail.category_id;
          chip.classList.toggle('bg-accent', isActive);
          chip.classList.toggle('text-on-accent', isActive);
          chip.classList.toggle('bg-surface-raised', !isActive);
          chip.classList.toggle('text-ink/70', !isActive);
          chip.classList.toggle('hover:bg-accent/10', !isActive);
          chip.classList.toggle('hover:text-accent', !isActive);
          chip.setAttribute('aria-checked', isActive ? 'true' : 'false');
        });
      }

      if (detail.transaction_date) {
        renderTransactionDate(form, detail.transaction_date);
      }

      // Update currency badge
      if (detail.currency) {
        const currencyBadge = form.querySelector('[data-currency-badge]') as HTMLElement | null;
        if (currencyBadge) {
          const meta = CURRENCY_META[detail.currency as Currency];
          if (meta) {
            currencyBadge.textContent = `${meta.symbol} ${detail.currency}`;
          }
        }
      }

      // Update submit button text
      const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      if (submitBtn) submitBtn.textContent = isDuplicate ? 'Save Entry' : 'Save Changes';

      // Update drawer title
      const titleEl = drawer.querySelector('[id$="-title"]');
      if (titleEl) {
        titleEl.textContent = `${isDuplicate ? 'Duplicate' : 'Edit'} ${type === 'expense' ? 'Expense' : 'Income'}`;
      }

      drawer.dispatchEvent(new CustomEvent('drawer:open'));
    }) as EventListener,
    { signal }
  );

  function resetEditMode(): void {
    const tabContainer = drawer.querySelector('[role="tablist"]');
    if (tabContainer) (tabContainer as HTMLElement).classList.remove('hidden');
    isEditMode = false;
    syncRecentSection();
    if (transferForm) resetTransferForm(transferForm);

    // Reset all forms back to create mode
    drawer.querySelectorAll('form[data-transaction-form]').forEach((form) => {
      const f = form as HTMLFormElement;
      f.dataset.mode = 'create';
      f.dataset.transactionId = '';
      delete f.dataset.entryId;

      // Reset fields manually (preserve structure)
      const titleInput = f.querySelector('input[name="title"]') as HTMLInputElement | null;
      const amountInput = f.querySelector('input[name="amount"]') as HTMLInputElement | null;
      if (titleInput) titleInput.value = '';
      if (amountInput) amountInput.value = '';

      // Reset category chips
      const chips = f.querySelectorAll<HTMLButtonElement>('[data-category-chip]');
      chips.forEach((chip) => {
        chip.classList.remove('bg-accent', 'text-on-accent');
        chip.classList.add(
          'bg-surface-raised',
          'text-ink/70',
          'hover:bg-accent/10',
          'hover:text-accent'
        );
        chip.setAttribute('aria-checked', 'false');
      });
      // Collapse overflow chips
      const overflowChips = f.querySelectorAll<HTMLButtonElement>('[data-category-overflow]');
      overflowChips.forEach((chip) => chip.classList.add('hidden'));
      const catToggle = f.querySelector('[data-category-toggle]') as HTMLButtonElement | null;
      if (catToggle) {
        catToggle.setAttribute('aria-expanded', 'false');
        catToggle.textContent = `+${overflowChips.length} more`;
      }
      const categorySelect = f.querySelector(
        'select[name="category_id"]'
      ) as HTMLSelectElement | null;
      // Auto-reselect for single-category forms (e.g. income with only "Salary");
      // clear for multi-category forms so the user must pick explicitly.
      const formCategories: Array<{ id: string }> = JSON.parse(f.dataset.categoriesJson || '[]');
      if (formCategories.length === 1) {
        const singleCatId = formCategories[0].id;
        if (categorySelect) categorySelect.value = singleCatId;
        chips.forEach((chip) => {
          const isActive = chip.dataset.categoryChip === singleCatId;
          chip.classList.toggle('bg-accent', isActive);
          chip.classList.toggle('text-on-accent', isActive);
          chip.classList.toggle('bg-surface-raised', !isActive);
          chip.classList.toggle('text-ink/70', !isActive);
          chip.classList.toggle('hover:bg-accent/10', !isActive);
          chip.classList.toggle('hover:text-accent', !isActive);
          chip.setAttribute('aria-checked', isActive ? 'true' : 'false');
        });
      } else {
        if (categorySelect) categorySelect.value = '';
      }

      const accountSelect = f.querySelector<HTMLSelectElement>('select[name="account_id"]');
      if (accountSelect) {
        showEntryAccounts(accountSelect, f.dataset.type === 'income' ? 'income' : 'expense');
      }
      const accountInput = f.querySelector<HTMLInputElement>('input[name="account_id"]');
      if (accountInput) accountInput.value = accountInput.dataset.defaultAccount ?? '';

      renderTransactionDate(f, f.dataset.today ?? '');

      // Reset currency badge
      const currencyInput = f.querySelector('input[name="currency"]') as HTMLInputElement | null;
      const currencyBadge = f.querySelector('[data-currency-badge]') as HTMLElement | null;
      if (currencyInput) currencyInput.value = DEFAULT_CURRENCY;
      if (currencyBadge) {
        const meta = CURRENCY_META[DEFAULT_CURRENCY];
        currencyBadge.textContent = `${meta.symbol} ${DEFAULT_CURRENCY}`;
      }

      const submitBtn = f.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      if (submitBtn) {
        submitBtn.textContent = 'Save Entry';
        // Force-disable until the form re-validates via user interaction or form:reset-state-changed
        submitBtn.disabled = true;
      }

      // Notify the form's client script to re-evaluate the submit button state.
      // For single-category forms the category is already restored above (valid),
      // but title/amount are empty so the button remains disabled until filled.
      f.dispatchEvent(new CustomEvent('form:reset-state-changed'));
    });

    // Restore drawer title
    const titleEl = drawer.querySelector('[id$="-title"]');
    if (titleEl) titleEl.textContent = 'Add Transaction';
  }

  // Reset when drawer closes
  drawer.addEventListener(
    'drawer-closed',
    () => {
      const hadSubmissions = hasSubmittedInSession;
      resetEditMode();
      resetSessionState();
      hasSubmittedInSession = false;

      if (hadSubmissions) {
        document.dispatchEvent(new CustomEvent('transactions-changed'));
      }
    },
    { signal }
  );
}

initTransactionDrawer();
document.addEventListener('astro:page-load', initTransactionDrawer);
document.addEventListener('astro:before-swap', () => {
  controller?.abort();
});
