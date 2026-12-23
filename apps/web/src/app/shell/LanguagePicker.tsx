import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Bootstrap } from '@usms/shared';
import { cn, toast } from '@usms/ui';
import { api, unwrap } from '../../lib/api';
import { bootstrapKey, useBootstrap } from '../../lib/bootstrap';
import { LANG_NAME, rememberLanguage, t, type Lang } from '../../lib/i18n';

/** The language this person sees: theirs if they're a parent and the school has it, else English. */
export function languageOf(boot: Bootstrap | undefined): Lang {
  const choice = boot?.user.locale;
  return boot && choicesOf(boot).some((l) => l === choice) ? (choice as Lang) : 'en';
}

/** Only parents choose; empty when the school has English alone. */
export function choicesOf(boot: Bootstrap): Lang[] {
  const portal = boot.user.roles.length > 0 && boot.user.roles.every((r) => r === 'parent');
  const extra = boot.settings.parentLanguages;
  return portal && extra.length ? ['en', ...extra] : [];
}

export function LanguagePicker() {
  const { data: boot } = useBootstrap();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (locale: Lang) => unwrap(api.PATCH('/api/v1/me', { body: { locale } })),
    onSuccess: (user, locale) => {
      rememberLanguage(locale); // the sign-in page opens in it next time
      qc.setQueryData<Bootstrap>(bootstrapKey, (b) =>
        b ? { ...b, user: { ...b.user, locale: user.locale } } : b,
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const choices = boot ? choicesOf(boot) : [];
  if (!choices.length) return null;
  const now = languageOf(boot);
  return (
    <div role="group" aria-label={t('Language')} className="flex flex-wrap gap-1">
      {choices.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === now}
          disabled={save.isPending}
          onClick={() => l !== now && save.mutate(l)}
          className={cn(
            'min-h-9 rounded-full border touch:min-h-11 px-3 text-sm focus-visible:outline-none focus-visible:shadow-focus',
            l === now
              ? 'border-brand bg-brand/10 font-medium text-text'
              : 'border-border text-muted hover:text-text',
          )}
        >
          {LANG_NAME[l]}
        </button>
      ))}
    </div>
  );
}
