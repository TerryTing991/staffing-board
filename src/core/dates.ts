// Dates are whole days since the epoch, so month lengths and daylight saving never matter.

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** True for a real calendar date with a four-digit year. */
export function isCompleteDate(value: string): boolean {
  if (!ISO_DATE.test(value) || Number(value.slice(0, 4)) < 1000) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Turns what someone typed, such as 2026/1/5 or 20260105, into 2026-01-05. Null if it is not a real date. */
export function normalizeDate(text: string): string | null {
  const m = text.trim().match(/^(\d{4})(?:\D(\d{1,2})\D(\d{1,2})|(\d{2})(\d{2}))$/);
  if (!m) return null;
  const iso = `${m[1]}-${(m[2] ?? m[4])!.padStart(2, '0')}-${(m[3] ?? m[5])!.padStart(2, '0')}`;
  return isCompleteDate(iso) ? iso : null;
}

const DAY_MS = 864e5;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function toDay(iso: string): number {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

export const fromDay = (day: number): Date => new Date(day * DAY_MS);
export const formatDay = (day: number): string => fromDay(day).toISOString().slice(0, 10);

/** Today in the viewer's own time zone. */
export function todayDay(now: Date = new Date()): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
}

export interface Bucket {
  s: number;
  e: number;
  label: string;
}

export interface WeekColumn extends Bucket {
  month: string;
  year: number;
}

/** One column per week, Monday to Sunday, covering every week that touches [from, to]. */
export function weeks(from: number, to: number): WeekColumn[] {
  const mondayOffset = (fromDay(from).getUTCDay() + 6) % 7;
  const out: WeekColumn[] = [];
  for (let s = from - mondayOffset; s <= to; s += 7) {
    const d = fromDay(s);
    out.push({ s, e: s + 6, label: String(d.getUTCDate()), month: MONTHS[d.getUTCMonth()] ?? '', year: d.getUTCFullYear() });
  }
  return out;
}
