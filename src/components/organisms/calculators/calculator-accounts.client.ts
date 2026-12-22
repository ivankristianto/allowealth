import { isZeroAmount } from '@/lib/calculators/plain-amount';
import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import type { AccountOutput } from '@/lib/types/account';

type PickableAccount = Pick<AccountOutput, 'name' | 'type' | 'balance' | 'account_class'>;

async function fetchAccounts(currency: Currency, signal: AbortSignal): Promise<PickableAccount[]> {
  const response = await fetch(`/api/accounts?currency=${currency}`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) throw new Error(`Accounts request failed with ${response.status}`);
  const body = (await response.json()) as { data: PickableAccount[] };
  return body.data;
}

export function bindAccountPicker(
  picker: HTMLElement,
  currency: Currency,
  onPick: (balance: string) => void,
  signal: AbortSignal
): void {
  const panel = picker.querySelector<HTMLElement>('[data-calc-accounts-panel]')!;
  const status = picker.querySelector<HTMLElement>('[data-calc-accounts-status]')!;
  const list = picker.querySelector<HTMLElement>('[data-calc-accounts-list]')!;
  const template = picker.querySelector<HTMLTemplateElement>('[data-calc-accounts-template]')!;

  const showStatus = (message: string) => {
    status.textContent = message;
    status.hidden = message === '';
    list.hidden = message !== '';
  };

  const load = async () => {
    showStatus('Loading your accounts…');
    try {
      const accounts = (await fetchAccounts(currency, signal)).filter(
        (account) =>
          (picker.dataset.calcAccounts === 'loans'
            ? account.type === 'loan'
            : (account.account_class === 'debt') === (picker.dataset.calcAccounts === 'debts')) &&
          !isZeroAmount(account.balance) &&
          !account.balance.startsWith('-')
      );
      list.replaceChildren(
        ...accounts.map((account) => {
          const item = template.content.cloneNode(true) as DocumentFragment;
          item.querySelector('[data-calc-account-name]')!.textContent = account.name;
          item.querySelector('[data-calc-account-balance]')!.textContent = formatMoneyString(
            account.balance,
            currency
          );
          item.querySelector('button')!.addEventListener('click', () => onPick(account.balance));
          return item;
        })
      );
      showStatus(
        accounts.length
          ? ''
          : picker.dataset.calcAccounts === 'loans'
            ? `No loan account in ${currency} has a balance to copy.`
            : `No account in ${currency} has a balance to copy.`
      );
    } catch {
      if (!signal.aborted) {
        showStatus('Your accounts could not be loaded. Close this and open it again to retry.');
      }
    }
  };

  panel.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState === 'open') void load();
  });
}
