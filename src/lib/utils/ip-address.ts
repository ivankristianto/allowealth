export function shortIpAddress(address: string): string {
  if (!address.includes(':') || address.includes('.')) return address;
  const url = URL.parse(`http://[${address}]`);
  if (!url) return address;
  const short = url.hostname.slice(1, -1);
  return short === '::' ? 'Unknown IP' : short;
}
