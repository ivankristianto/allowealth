import { addMonths } from '@/lib/finance/months';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import {
  addressForPeriod,
  ENTRY_TYPES,
  HOME,
  pageKey,
  PAGES_WITH_MONTHS,
  type SavedPages,
  transactionsAddress,
} from './pages';
import { OFFLINE_COPY_HEADER, OFFLINE_COPY_MONTHS, offlineCopyHeader } from './request';

const PARALLEL_REQUESTS = 3;
const REQUEST_TIMEOUT_MS = 30_000;

const ownerOf = (page: Document) =>
  page.querySelector<HTMLMetaElement>('meta[name="offline-copy-owner"]')?.content;

export class OtherOwnerError extends Error {}

function readCurrencies(): { currencies: string[]; active: string } {
  const options = [...document.querySelectorAll<HTMLElement>('[data-currency-value]')];
  const active = options.find((option) => option.getAttribute('aria-checked') === 'true');
  const currencies = new Set(options.map((option) => option.dataset.currencyValue ?? ''));
  return {
    currencies: currencies.size > 0 ? [...currencies] : [''],
    active: active?.dataset.currencyValue ?? '',
  };
}

function periodsOf(page: Document): { selected: string; all: string[] } {
  const navigator = page.querySelector<HTMLElement>('[data-period-navigator]');
  const options = JSON.parse(navigator?.dataset.periodOptions ?? '[]') as { value: string }[];
  return {
    selected: navigator?.querySelector<HTMLInputElement>('[data-period-input]')?.value ?? '',
    all: options.map(({ value }) => value),
  };
}

const pageCountOf = (page: Document) =>
  Number(page.querySelector<HTMLElement>('[data-pagination]')?.dataset.totalPages ?? 1);

export async function capturePages(owner: string, signal: AbortSignal): Promise<SavedPages> {
  const { currencies, active } = readCurrencies();
  const month = getWorkspaceMonth();
  const months = Array.from({ length: OFFLINE_COPY_MONTHS }, (_, back) => addMonths(month, -back));
  const saved: SavedPages = { currency: active, month, pages: {}, entries: {} };
  const failed = new AbortController();

  async function read(currency: string, address: string) {
    const response = await fetch(address, {
      headers: {
        Accept: 'text/html',
        [OFFLINE_COPY_HEADER]: offlineCopyHeader({ currency, months }),
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, failed.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    const html = await response.text();
    const page = new DOMParser().parseFromString(html, 'text/html');
    if (ownerOf(page) !== owner) throw new OtherOwnerError();
    return { html, page };
  }

  async function keep(currency: string, address: string) {
    const { html, page } = await read(currency, address);
    saved.pages[pageKey(currency, address)] = html;
    return page;
  }

  async function keepAll(currency: string, addresses: string[]) {
    const pages: Document[] = [];
    const next = addresses.entries();
    const work = async () => {
      for (const [index, address] of next) pages[index] = await keep(currency, address);
    };
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, work));
    return pages;
  }

  async function keepMonths(currency: string, path: (typeof PAGES_WITH_MONTHS)[number]) {
    const { html, page } = await read(currency, path);
    const { selected, all } = periodsOf(page);
    const url = new URL(path, location.origin);
    const entry = addressForPeriod(url, selected, month);
    saved.entries[pageKey(currency, path)] = entry;
    if (path !== '/transactions') {
      saved.pages[pageKey(currency, entry)] = html;
      const others = all.map((period) => addressForPeriod(url, period, month));
      await keepAll(
        currency,
        others.filter((address) => address !== entry)
      );
      return;
    }
    const lists = all.flatMap((period) => ENTRY_TYPES.map((type) => ({ type, period })));
    const firstPages = await keepAll(
      currency,
      lists.map(({ type, period }) => transactionsAddress(type, period))
    );
    await keepAll(
      currency,
      lists.flatMap(({ type, period }, index) =>
        Array.from({ length: Math.max(0, pageCountOf(firstPages[index]!) - 1) }, (_, more) =>
          transactionsAddress(type, period, more + 2)
        )
      )
    );
  }

  try {
    for (const currency of currencies) {
      for (const path of PAGES_WITH_MONTHS) await keepMonths(currency, path);
      await keep(currency, HOME);
    }
  } catch (error) {
    failed.abort();
    throw error;
  }
  return saved;
}
