const IST = 'Asia/Kolkata';
const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
const abs = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  dateStyle: 'medium',
  timeStyle: 'short',
});
const long = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export const formatIst = (iso: string | Date) => abs.format(new Date(iso));
export const formatToday = (d = new Date()) => long.format(d);

export function timeAgo(iso: string | Date, now = Date.now()): string {
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return 'just now';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 7 * 86_400) return rtf.format(Math.round(s / 86_400), 'day');
  return formatIst(iso);
}

/** Time-aware greeting in IST (DESIGN §9). */
export function greeting(name: string, d = new Date()): string {
  const h = Number(
    new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: 'numeric', hour12: false }).format(d),
  );
  const part =
    h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${name.split(' ')[0]}`;
}

const calendar = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
/** Calendar date `YYYY-MM-DD` → `1 Apr 2026` (no timezone shift: it's a date, not an instant). */
export const formatDate = (ymd: string) => calendar.format(new Date(`${ymd}T00:00:00Z`));
