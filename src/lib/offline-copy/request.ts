export const OFFLINE_COPY_HEADER = 'X-Offline-Copy';
export const OFFLINE_COPY_MONTHS = 3;

export interface OfflineCopyRequest {
  currency: string;
  months: string[];
}

export function offlineCopyHeader({ currency, months }: OfflineCopyRequest): string {
  return new URLSearchParams({ currency, months: months.join(',') }).toString();
}

export function readOfflineCopyHeader(value: string | null): OfflineCopyRequest | undefined {
  if (value === null) return undefined;
  const params = new URLSearchParams(value);
  return {
    currency: params.get('currency') ?? '',
    months: (params.get('months') ?? '').split(',').filter(Boolean),
  };
}

export function activeCurrencyOf({
  locals,
  cookies,
}: {
  locals: { offlineCopy?: OfflineCopyRequest };
  cookies: { get(name: string): { value: string } | undefined };
}): string {
  return locals.offlineCopy?.currency || cookies.get('activeCurrency')?.value || '';
}

export function isoMonthOf(period: string): string {
  const parts = /^(\d{2})-(\d{4})$/.exec(period);
  return parts ? `${parts[2]}-${parts[1]}` : period;
}
