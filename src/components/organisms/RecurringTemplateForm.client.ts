import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import type {
  EditedTemplate,
  initRecurringTemplateForm,
  RecurringTemplatePrefill,
} from './recurring-template-form.client';

type RecurringForm = ReturnType<typeof initRecurringTemplateForm>;

function bindRecurringTemplateForm(signal: AbortSignal): void {
  const drawer = document.getElementById('recurring-template-drawer');
  const form = document.getElementById('recurring-template-form') as HTMLFormElement | null;
  if (!drawer || !form) return;
  let loading: Promise<RecurringForm> | null = null;

  const open = async (fill: (recurringForm: RecurringForm) => void): Promise<void> => {
    drawer.dispatchEvent(new CustomEvent('drawer:open'));
    loading ??= import('./recurring-template-form.client').then((module) =>
      module.initRecurringTemplateForm(drawer, form, signal)
    );
    try {
      fill(await loading);
      form.inert = false;
    } catch {
      loading = null;
      drawer.dispatchEvent(new CustomEvent('drawer:close'));
      addToast('Could not open the form. Check your connection and try again.', 'error');
    }
  };

  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target as Element).closest('[data-open-recurring-template]')) return;
      event.preventDefault();
      void open((recurringForm) => recurringForm.startNew());
    },
    { signal }
  );
  document.addEventListener(
    'open-recurring-template-drawer',
    (event) => {
      const { prefill } = (event as CustomEvent<{ prefill: RecurringTemplatePrefill }>).detail;
      void open((recurringForm) => recurringForm.startNew(prefill));
    },
    { signal }
  );
  document.addEventListener(
    'edit-recurring-template-drawer',
    (event) => {
      const template = (event as CustomEvent<EditedTemplate>).detail;
      void open((recurringForm) => recurringForm.startEdit(template));
    },
    { signal }
  );
}

onPageReady(bindRecurringTemplateForm);
