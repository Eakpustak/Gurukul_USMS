import type { Notification, NotificationWords } from '@usms/shared';
import { t } from './i18n';

/** A line sent as a pattern, in the parent's language; labels in its blanks are translated too. */
function say(w: NotificationWords): string {
  const vars = { ...w.vars };
  for (const k of w.labels ?? []) if (k in vars) vars[k] = t(String(vars[k]));
  return t(w.key, vars);
}

/** The notification's title as this person reads it (docs/I18N.md); plain lines as sent. */
export const titleOf = (n: Pick<Notification, 'title' | 'text'>) =>
  n.text?.title ? say(n.text.title) : n.title;

export const bodyOf = (n: Pick<Notification, 'body' | 'text'>) =>
  n.text?.body ? say(n.text.body) : n.body;
