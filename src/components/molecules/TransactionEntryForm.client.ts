/** Transaction entry form: type and category chips, account-driven currency, validation and submit. */

import { nanoid } from 'nanoid';
import { addToast } from '@/lib/stores/toastStore';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { CURRENCY_META, DEFAULT_CURRENCY } from '@/lib/constants/currency';
import type { Currency } from '@/lib/constants/currency';
import { attachAmountFormatter, stripAmountFormatting } from '@/lib/formatting/amount-input';
import type { AmountFormatterHandle } from '@/lib/formatting/amount-input';
import { addDaysISO } from '@/lib/utils/date';
import { renderTransactionDate } from '@/lib/ui/transaction-date.client';
import { getWorkspaceToday } from '@/lib/utils/workspace-time.client';
import type { TransactionOutput } from '@/lib/types/transaction';

function initTransactionEntryForms() {
  document.querySelectorAll<HTMLFormElement>('[data-transaction-form]').forEach(initForm);
}

function initForm(form: HTMLFormElement) {
  if (form.dataset.initialized === 'true') return;
  form.dataset.initialized = 'true';

  const formId = form.id;
  const formError = document.getElementById(`${formId}-error`);
  const submitButton = form.querySelector('button[type="submit"]') as HTMLButtonElement | null;
  const action = form.dataset.action || '/api/transactions';
  const modalId = form.dataset.modalId || '';
  const todayStr = form.dataset.today || getWorkspaceToday();
  const yesterdayStr = form.dataset.yesterday || addDaysISO(todayStr, -1);

  const categories = JSON.parse(form.dataset.categoriesJson || '[]');
  const accounts = JSON.parse(form.dataset.accountsJson || '[]') as Array<{
    id: string;
    currency?: Currency;
  }>;

  const categoryChips = form.querySelectorAll<HTMLButtonElement>('[data-category-chip]');
  const categorySelect = form.querySelector(
    'select[name="category_id"]'
  ) as HTMLSelectElement | null;
  function setActiveChip(categoryId: string) {
    categoryChips.forEach((chip) => {
      const isActive = chip.dataset.categoryChip === categoryId;
      chip.classList.toggle('bg-accent', isActive);
      chip.classList.toggle('text-on-accent', isActive);
      chip.classList.toggle('bg-surface-raised', !isActive);
      chip.classList.toggle('text-ink/70', !isActive);
      chip.classList.toggle('hover:bg-accent/10', !isActive);
      chip.classList.toggle('hover:text-accent', !isActive);
      chip.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
    if (categorySelect) {
      categorySelect.value = categoryId;
      categorySelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    validateField('category_id', categoryId);
    ensureCategoryVisible(categoryId);
  }

  categoryChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const catId = chip.dataset.categoryChip || '';
      setActiveChip(catId);
    });
  });

  const overflowChips = form.querySelectorAll<HTMLButtonElement>('[data-category-overflow]');
  const toggleBtn = form.querySelector('[data-category-toggle]') as HTMLButtonElement | null;

  if (toggleBtn && overflowChips.length > 0) {
    toggleBtn.addEventListener('click', () => {
      const isExpanded = toggleBtn.getAttribute('aria-expanded') === 'true';
      if (isExpanded) {
        overflowChips.forEach((chip) => {
          const isActive = chip.getAttribute('aria-checked') === 'true';
          chip.classList.toggle('hidden', !isActive);
        });
      } else {
        overflowChips.forEach((chip) => chip.classList.remove('hidden'));
      }
      toggleBtn.setAttribute('aria-expanded', isExpanded ? 'false' : 'true');
      const label = isExpanded ? `+${overflowChips.length} more` : 'Less';
      toggleBtn.textContent = label;
      toggleBtn.setAttribute(
        'aria-label',
        isExpanded ? `Show ${overflowChips.length} more categories` : 'Show less categories'
      );
    });
  }

  // Auto-expand if selecting a hidden category (e.g., in edit mode)
  function ensureCategoryVisible(categoryId: string) {
    if (!toggleBtn || overflowChips.length === 0) return;
    const isOverflow = Array.from(overflowChips).some((c) => c.dataset.categoryChip === categoryId);
    if (isOverflow && toggleBtn.getAttribute('aria-expanded') !== 'true') {
      overflowChips.forEach((chip) => chip.classList.remove('hidden'));
      toggleBtn.setAttribute('aria-expanded', 'true');
      toggleBtn.textContent = 'Less';
      toggleBtn.setAttribute('aria-label', 'Show less categories');
    }
  }

  const datePickBtns = form.querySelectorAll<HTMLElement>('[data-date-pick]');
  const dateCustomInput = form.querySelector('[data-date-custom]') as HTMLInputElement | null;
  const dateError = form.querySelector<HTMLElement>('[data-date-error]');
  const dateErrorMessage = dateError?.querySelector('[data-date-error-message]');
  const hiddenDateInput = form.querySelector(
    'input[name="transaction_date"]'
  ) as HTMLInputElement | null;

  function setDateValue(dateStr: string) {
    renderTransactionDate(form, dateStr, todayStr, yesterdayStr);
    validateField('transaction_date', dateStr);
  }

  datePickBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const pick = btn.dataset.datePick || '';
      if (pick === 'today') {
        e.preventDefault();
        setDateValue(todayStr);
      } else if (pick === 'yesterday') {
        e.preventDefault();
        setDateValue(yesterdayStr);
      } else if (pick === 'custom' && dateCustomInput) {
        try {
          dateCustomInput.showPicker();
          e.preventDefault();
        } catch {
          dateCustomInput.focus();
        }
      }
    });
  });

  if (dateCustomInput) {
    dateCustomInput.addEventListener('input', () => {
      renderTransactionDate(form, dateCustomInput.value, todayStr, yesterdayStr);
      updateSubmitButton();
    });
    dateCustomInput.addEventListener('change', () => {
      setDateValue(dateCustomInput.value);
    });
  }

  // === Currency derived from selected account ===
  const currencyBadge = form.querySelector('[data-currency-badge]') as HTMLElement | null;
  const currencyInput = form.querySelector('input[name="currency"]') as HTMLInputElement | null;

  function applyCurrency(currency: Currency) {
    if (currencyInput) {
      currencyInput.value = currency;
    }

    if (currencyBadge) {
      const meta = CURRENCY_META[currency];
      currencyBadge.textContent = `${meta.symbol} ${currency}`;
      currencyBadge.setAttribute('aria-label', `Currency: ${currency}`);
    }

    amountFormatter?.updateCurrency(currency);
  }

  function syncCurrencyFromSelectedAccount() {
    if (!currencyInput) return;

    const accountSelect = form.querySelector(
      'select[name="account_id"]'
    ) as HTMLSelectElement | null;
    const accountId =
      accountSelect?.value ||
      (form.querySelector('input[name="account_id"]') as HTMLInputElement | null)?.value ||
      '';
    const selectedAccount = accounts.find((account) => account.id === accountId);
    const currency = (selectedAccount?.currency || DEFAULT_CURRENCY) as Currency;
    applyCurrency(currency);
  }

  const validators: Record<string, { validate: (value: string) => string | null }> = {
    title: {
      validate: (value) => {
        if (!value || value.trim() === '') return 'Title is required';
        if (value.length > 200) return 'Title must not exceed 200 characters';
        return null;
      },
    },
    amount: {
      validate: (value) => {
        if (!value || value.trim() === '') return 'Amount is required';
        const currentCurrency = (currencyInput?.value || DEFAULT_CURRENCY) as Currency;
        const cleanValue = stripAmountFormatting(value, currentCurrency);
        const num = Number(cleanValue);
        if (isNaN(num)) return 'Amount must be a valid number';
        if (num <= 0) return 'Amount must be greater than 0';
        return null;
      },
    },
    transaction_date: {
      validate: (value) => {
        if (!value || value.trim() === '') return 'Date is required';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Date must be in YYYY-MM-DD format';
        const date = new Date(value);
        if (isNaN(date.getTime())) return 'Invalid date';
        if (value > getWorkspaceToday()) return 'Date cannot be in the future';
        return null;
      },
    },
    category_id: {
      validate: (value) => {
        if (!value || value.trim() === '') return 'Category is required';
        return null;
      },
    },
    account_id: {
      validate: (value) => {
        if (!value || value.trim() === '') return 'Account is required';
        return null;
      },
    },
  };

  const fieldErrors: Record<string, string | null> = {};
  let isResetting = false;
  let activeSubmission: symbol | null = null;

  function updateFieldErrorUI(fieldName: string, errorMessage: string | null) {
    const field =
      fieldName === 'transaction_date'
        ? dateCustomInput
        : form.querySelector<HTMLElement>(`[name="${fieldName}"]`);
    const fieldContainer = (
      fieldName === 'category_id' ? form.querySelector('[data-category-chips]') : field
    )?.closest('[data-form-field]');
    if (!fieldContainer) return;

    const errorDivId = `${formId}-${fieldName}-error`;

    if (fieldName === 'transaction_date' && dateCustomInput && dateError && dateErrorMessage) {
      dateCustomInput.setAttribute('aria-invalid', String(!!errorMessage));
      if (errorMessage) dateCustomInput.setAttribute('aria-describedby', errorDivId);
      else dateCustomInput.removeAttribute('aria-describedby');
      dateError.hidden = !errorMessage;
      dateErrorMessage.textContent = errorMessage ?? '';
      return;
    }

    fieldContainer.querySelector('.field-error')?.remove();

    if (errorMessage) {
      if (field) {
        field.classList.add('input-invalid', 'border-danger');
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', errorDivId);
      }

      const errorDiv = document.createElement('div');
      errorDiv.className = 'field-error text-danger text-sm mt-1';
      errorDiv.id = errorDivId;
      errorDiv.textContent = errorMessage;
      errorDiv.setAttribute('role', 'alert');
      fieldContainer.appendChild(errorDiv);
    } else {
      if (field) {
        field.classList.remove('input-invalid', 'border-danger');
        field.setAttribute('aria-invalid', 'false');
        field.removeAttribute('aria-describedby');
      }
    }
  }

  function validateField(fieldName: string, value: string): string | null {
    if (isResetting) return null;
    const validator = validators[fieldName];
    if (!validator) return null;

    const error = validator.validate(value);
    fieldErrors[fieldName] = error;
    updateFieldErrorUI(fieldName, error);
    updateSubmitButton();
    return error;
  }

  function validateForm(): boolean {
    const formData = new FormData(form);
    let isValid = true;

    for (const fieldName of Object.keys(validators)) {
      const value = String(formData.get(fieldName) || '');
      const error = validateField(fieldName, value);
      if (error) isValid = false;
    }

    return isValid;
  }

  function updateSubmitButton() {
    if (!submitButton) return;

    const requiredFields = ['title', 'amount', 'transaction_date', 'category_id', 'account_id'];
    let allValid = true;

    for (const fieldName of requiredFields) {
      const field = form.querySelector(`[name="${fieldName}"]`) as HTMLInputElement | null;
      const value = field?.value || '';
      const hasError = fieldErrors[fieldName] !== null && fieldErrors[fieldName] !== undefined;

      if (hasError || !value || value.trim() === '') {
        allValid = false;
        break;
      }
    }

    submitButton.disabled = activeSubmission !== null || !allValid;
  }

  function clearFieldErrors() {
    form.querySelectorAll('.field-error').forEach((el) => el.remove());
    form.querySelectorAll('.input-invalid, .border-danger').forEach((el) => {
      el.classList.remove('input-invalid', 'border-danger');
    });
    if (formError) {
      formError.classList.add('hidden');
      formError.textContent = '';
    }
  }

  async function openSavedEntry(transactionId: string) {
    try {
      const response = await fetch(`${action}/${transactionId}`);
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error?.message || 'Failed to load the saved entry');
      }
      const saved: TransactionOutput = result.data;
      form.dispatchEvent(new CustomEvent('form:reset-state-changed'));
      document.dispatchEvent(
        new CustomEvent('edit-transaction-drawer', {
          detail: {
            id: saved.id,
            type: saved.type,
            description: saved.description,
            amount: saved.amount,
            currency: saved.currency,
            category_id: saved.category?.id,
            account_id: saved.account.id,
            transaction_date: String(saved.transaction_date).slice(0, 10),
          },
        })
      );
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Failed to load the saved entry', 'error');
    }
  }

  function showFormError(message: string, savedTransactionId?: string) {
    if (!formError) return;
    formError.textContent = message;
    if (savedTransactionId) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'link min-h-11 font-semibold';
      open.textContent = 'Open saved entry';
      open.addEventListener('click', () => void openSavedEntry(savedTransactionId));
      formError.append(open);
    }
    formError.classList.remove('hidden');
    formError.scrollIntoView({ block: 'center' });
  }

  function setFieldError(fieldName: string, message: string) {
    let fieldContainer: Element | null = null;
    if (fieldName === 'category_id') {
      fieldContainer =
        form.querySelector('[data-category-chips]')?.closest('[data-form-field]') || null;
    } else {
      fieldContainer =
        form.querySelector(`[name="${fieldName}"]`)?.closest('[data-form-field]') || null;
    }
    if (!fieldContainer) return;

    const existingError = fieldContainer.querySelector('.field-error');
    if (existingError) existingError.remove();

    const input = fieldContainer.querySelector('input, select, textarea');
    if (input) {
      input.classList.add('input-invalid', 'border-danger');
    }

    const errorDiv = document.createElement('div');
    errorDiv.className = 'field-error text-danger text-sm mt-1';
    errorDiv.textContent = message;
    fieldContainer.appendChild(errorDiv);
  }

  function attachValidationListeners() {
    const titleInput = form.querySelector('input[name="title"]');
    titleInput?.addEventListener('input', (e: Event) => {
      validateField('title', (e.target as HTMLInputElement).value);
    });

    const amountInput = form.querySelector('input[name="amount"]');
    amountInput?.addEventListener('input', (e: Event) => {
      validateField('amount', (e.target as HTMLInputElement).value);
    });

    categorySelect?.addEventListener('change', (e: Event) => {
      validateField('category_id', (e.target as HTMLSelectElement).value);
    });

    const accountSelect = form.querySelector('select[name="account_id"]');
    accountSelect?.addEventListener('change', (e: Event) => {
      validateField('account_id', (e.target as HTMLSelectElement).value);
      syncCurrencyFromSelectedAccount();
    });
  }

  function closeModal() {
    if (modalId) {
      const modal = document.getElementById(modalId) as HTMLDialogElement | null;
      if (modal) {
        modal.close();
        return;
      }
    }
    const parentDrawer = form.closest('[data-drawer]') as HTMLElement | null;
    if (parentDrawer) {
      parentDrawer.dispatchEvent(new CustomEvent('drawer:close'));
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const transactionType = form.dataset.type || 'expense';
    const formMode = form.dataset.mode || 'create';
    const transactionId = form.dataset.transactionId || '';
    const isEditMode = formMode === 'edit';

    const isFormValid = validateForm();
    if (!isFormValid) {
      const firstErrorField = form.querySelector('[aria-invalid="true"]') as HTMLElement | null;
      firstErrorField?.focus();
      return;
    }

    clearFieldErrors();
    const submission = Symbol('submission');
    activeSubmission = submission;
    const formWasReset = () => activeSubmission !== submission;
    const reportAfterReset = (message: string, type: 'success' | 'error') => {
      addToast(message, type);
      form.dispatchEvent(new CustomEvent('transaction-unconfirmed'));
    };

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'Saving...';
    }

    try {
      const formData = new FormData(form);
      const data = {
        type: transactionType,
        description: String(formData.get('title') || ''),
        amount: stripAmountFormatting(
          String(formData.get('amount') || '0'),
          (formData.get('currency') || DEFAULT_CURRENCY) as Currency
        ),
        currency: String(formData.get('currency') || DEFAULT_CURRENCY),
        category_id: String(formData.get('category_id') || ''),
        account_id: String(formData.get('account_id') || ''),
        transaction_date: String(formData.get('transaction_date') || todayStr),
      };

      const apiUrl = isEditMode ? `${action}/${transactionId}` : action;
      const method = isEditMode ? 'PUT' : 'POST';

      form.dataset.entryId = form.dataset.entryId ?? nanoid();
      const response = await fetch(apiUrl, {
        method,
        headers: getCsrfHeaders({
          'Content-Type': 'application/json',
          ...(!isEditMode && { 'Idempotency-Key': form.dataset.entryId }),
        }),
        body: JSON.stringify(data),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (formWasReset()) {
          reportAfterReset(result.error?.message || 'Failed to save transaction', 'error');
          return;
        }
        if (Array.isArray(result.error?.details)) {
          result.error.details.forEach((issue: { path: (string | number)[]; message: string }) => {
            const fieldName = issue.path.join('.') || 'general';
            setFieldError(fieldName, issue.message);
          });
          const firstInvalidField = form.querySelector(
            '.input-invalid, .select-invalid, .border-danger'
          ) as HTMLElement | null;
          firstInvalidField?.focus();
        } else {
          const message = result.error?.message || 'Failed to save transaction';
          const alreadySaved = result.error?.code === 'DUPLICATE_TRANSACTION';
          const savedId = alreadySaved ? result.error.details?.transaction_id : undefined;
          if (alreadySaved && !savedId) {
            delete form.dataset.entryId;
            showFormError(`${message} Save again to add it as a new entry.`);
          } else {
            showFormError(message, savedId);
          }
        }
      } else {
        const actionWord = isEditMode ? 'updated' : 'saved';
        const successMessage = `${transactionType === 'expense' ? 'Expense' : 'Income'} ${actionWord} successfully!`;
        if (formWasReset()) {
          reportAfterReset(successMessage, 'success');
          return;
        }
        delete form.dataset.entryId;
        addToast(successMessage, 'success');

        const isBulk = form.dataset.bulk === 'true';

        if (isBulk && !isEditMode) {
          form.dispatchEvent(
            new CustomEvent('transaction-submitted', {
              detail: result.data,
              bubbles: true,
            })
          );

          // Preserve date, account, and category on reset
          const prevDate = hiddenDateInput?.value || todayStr;
          const prevAccount = (form.querySelector('select[name="account_id"]') as HTMLSelectElement)
            ?.value;
          const prevCategory = categorySelect?.value || '';
          const prevCurrency = currencyInput?.value || DEFAULT_CURRENCY;

          // Suppress validation during programmatic reset to prevent
          // input event listeners from showing errors on empty fields
          isResetting = true;

          // Reset title and amount only
          const titleInput = form.querySelector('input[name="title"]') as HTMLInputElement;
          const amountInput = form.querySelector('input[name="amount"]') as HTMLInputElement;
          if (titleInput) titleInput.value = '';
          if (amountInput) amountInput.value = '';

          // Restore preserved values
          setDateValue(prevDate);

          const accountSel = form.querySelector('select[name="account_id"]') as HTMLSelectElement;
          if (accountSel && prevAccount) accountSel.value = prevAccount;

          if (prevCategory) {
            setActiveChip(prevCategory);
          }

          if (currencyInput) currencyInput.value = prevCurrency;
          if (currencyBadge) {
            const meta = CURRENCY_META[prevCurrency as Currency];
            if (meta) {
              currencyBadge.textContent = `${meta.symbol} ${prevCurrency}`;
            }
          }
          amountFormatter?.updateCurrency(prevCurrency as Currency);

          isResetting = false;

          Object.keys(fieldErrors).forEach((k) => {
            fieldErrors[k] = null;
          });
          clearFieldErrors();

          updateSubmitButton();
          // Auto-focus amount for rapid entry
          amountInput?.focus();
        } else {
          closeModal();
          document.dispatchEvent(new CustomEvent('transactions-changed'));
        }
      }
    } catch {
      if (formWasReset()) {
        reportAfterReset('Network error. Check whether your last entry was saved.', 'error');
        return;
      }
      showFormError('Network error. Please try again.');
      form.dispatchEvent(new CustomEvent('transaction-unconfirmed'));
    } finally {
      const wasReset = formWasReset();
      if (!wasReset) activeSubmission = null;
      if (submitButton && !wasReset) {
        submitButton.disabled = false;
        const currentMode = form.dataset.mode || 'create';
        submitButton.textContent = currentMode === 'edit' ? 'Save Changes' : 'Save Entry';
      }
    }
  });

  attachValidationListeners();
  updateSubmitButton();

  // When the drawer resets this form, re-evaluate the submit button state.
  // resetEditMode() in TransactionDrawer.client.ts dispatches this event after resetting fields.
  // Clear stale fieldErrors first so a prior failed-submit error doesn't keep the button disabled.
  form.addEventListener('form:reset-state-changed', () => {
    activeSubmission = null;
    Object.keys(fieldErrors).forEach((k) => {
      fieldErrors[k] = null;
    });
    clearFieldErrors();
    syncCurrencyFromSelectedAccount();
    updateFieldErrorUI('transaction_date', null);
    updateSubmitButton();
  });

  // Attach amount formatter for thousand separators
  const amountInputEl = form.querySelector('input[name="amount"]') as HTMLInputElement;
  let amountFormatter: AmountFormatterHandle | null = null;
  if (amountInputEl) {
    const initialCurrency = (currencyInput?.value || DEFAULT_CURRENCY) as Currency;
    amountFormatter = attachAmountFormatter(amountInputEl, initialCurrency);
  }

  syncCurrencyFromSelectedAccount();

  // Auto-select single category on first load (no choice needed, improves UX for fresh installs).
  // Must run AFTER amountFormatter is initialized so account-driven currency sync can update locale.
  if (categories.length === 1 && categorySelect && !categorySelect.value) {
    setActiveChip(categories[0].id);
  }

  // Auto-focus amount field on initial load (only for create mode)
  if (form.dataset.mode === 'create') {
    const amountInput = form.querySelector('input[name="amount"]') as HTMLInputElement;
    // Delay focus to avoid conflicts with drawer animation
    setTimeout(() => amountInput?.focus(), 100);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTransactionEntryForms);
} else {
  initTransactionEntryForms();
}

document.addEventListener('astro:page-load', initTransactionEntryForms);
