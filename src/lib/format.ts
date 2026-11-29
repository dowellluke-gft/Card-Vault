const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const money = (n: number | null | undefined) => (n == null ? '—' : usd.format(n));
export const moneyShort = (n: number) => (Math.abs(n) >= 10000 ? usd0.format(n) : usd.format(n));
export const pct = (n: number) => `${(Math.round(n * 1000) / 10).toFixed(n >= 1 || n === 0 ? 0 : 1)}%`;
export const year = (d?: string) => (d ? d.slice(0, 4) : '');

export function dateLabel(d?: string | number) {
  if (d == null || d === '') return '—';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
