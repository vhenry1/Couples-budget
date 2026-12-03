/** Calendar helpers. Dates are 'YYYY-MM-DD' strings in device-local time; months are 'YYYY-MM-01'. */

const pad = (n: number) => String(n).padStart(2, '0');

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

export function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthStart(d: Date | string): string {
  const s = typeof d === 'string' ? d : toLocalDate(d);
  return `${s.slice(0, 7)}-01`;
}

export function addMonths(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}-01`;
}

export function monthLabel(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}
