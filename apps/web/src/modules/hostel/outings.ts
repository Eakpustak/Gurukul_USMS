import type { HostelOuting } from '@usms/shared';

const fmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
export const when = (iso: string) => fmt.format(new Date(iso));
export const span = (o: HostelOuting) => `${when(o.leavesAt)} → ${when(o.returnsBy)}`;
/** A local datetime-input value (IST) as an ISO instant. */
export const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : '');
/** Now + hours as a datetime-input value (IST). */
export const localIn = (hours: number) =>
  new Date(Date.now() + 5.5 * 3600_000 + hours * 3600_000).toISOString().slice(0, 16);
