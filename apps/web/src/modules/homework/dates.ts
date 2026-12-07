const dayName = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "Today", "Tomorrow", or e.g. "Wed, 9 Dec". */
export function dueLabel(dueOn: string, today: string) {
  if (dueOn === today) return 'Today';
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  if (dueOn === t.toISOString().slice(0, 10)) return 'Tomorrow';
  return dayName.format(new Date(`${dueOn}T00:00:00Z`));
}
