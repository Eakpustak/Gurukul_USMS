import { t } from '../../../lib/i18n';
import { GraduationCap } from 'lucide-react';
import { useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { RELATION_LABEL } from '@usms/shared';
import { Avatar, Card, EmptyState, ErrorState, Skeleton, tabKeys } from '@usms/ui';
import { LanguagePicker } from '../../../app/shell/LanguagePicker';
import { ChildCards } from '../../../app/ChildCards';
import { formatToday, greeting } from '../../../lib/format';
import { useMyChildren } from '../api';

/**
 * Parent home (DESIGN §8 "Parent home"): child switcher, then the chosen child's card.
 * Designed at 360 px first; modules add cards below it (attendance now; notices, fees later).
 */
export default function FamilyPage() {
  const q = useMyChildren();
  const [picked, setPicked] = useState<string | null>(null);
  // A notification about one child opens on that child (`/family?child=…#card`).
  const { asked, visit } = useRouterState({
    select: (st) => ({
      asked: (st.location.search as { child?: string }).child,
      visit: st.location.state.__TSR_key,
    }),
    structuralSharing: true,
  });
  useEffect(() => {
    if (asked) setPicked(asked);
  }, [asked, visit]);

  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4" aria-busy>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  const kids = q.data.data;
  const child = kids.find((k) => k.id === picked) ?? kids[0];
  const first = q.data.guardianName?.split(' ')[0] ?? '';

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">{formatToday()}</p>
        <h1 className="text-[2rem] font-semibold leading-tight">{greeting(first)}</h1>
        <LanguagePicker />
      </header>

      {!kids.length ? (
        <Card>
          <EmptyState icon={<GraduationCap />} title={t('No children linked yet')}>
            {t('Ask the school office to check that your mobile number is on your child’s record.')}
          </EmptyState>
        </Card>
      ) : (
        <>
          {kids.length > 1 ? (
            <div
              role="tablist"
              onKeyDown={tabKeys}
              aria-label={t('Your children')}
              className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
            >
              {kids.map((k) => {
                const on = k.id === child!.id;
                return (
                  <button
                    key={k.id}
                    role="tab"
                    aria-selected={on}
                    tabIndex={on ? 0 : -1}
                    onClick={() => setPicked(k.id)}
                    className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-4 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus ${
                      on
                        ? 'border-brand bg-brand/10 font-medium text-text'
                        : 'border-border text-muted hover:text-text'
                    }`}
                  >
                    <Face name={k.name} url={k.photoUrl} className="size-9" />
                    {k.firstName}
                  </button>
                );
              })}
            </div>
          ) : null}

          <Card className="flex items-center gap-4 p-5" role="tabpanel">
            <Face name={child!.name} url={child!.photoUrl} className="size-16 text-base" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="truncate text-lg font-semibold">{child!.name}</p>
              <p className="text-sm text-muted">
                {child!.classLabel
                  ? `${child!.classLabel}${child!.sectionName ? ` · ${t('Section {name}', { name: child!.sectionName })}` : ''}${child!.rollNo ? ` · ${t('Roll {no}', { no: child!.rollNo })}` : ''}`
                  : t('Not placed in a class yet')}
              </p>
              <p className="text-xs text-muted">
                {t('Adm. no. {no}', { no: child!.admissionNo })} ·{' '}
                {t('You: {relation}', { relation: t(RELATION_LABEL[child!.relation]) })}
              </p>
            </div>
          </Card>

          <ChildCards key={child!.id} studentId={child!.id} firstName={child!.firstName} />
        </>
      )}
    </div>
  );
}

function Face({ name, url, className }: { name: string; url: string | null; className: string }) {
  return url ? (
    <img src={url} alt="" className={`${className} shrink-0 rounded-full object-cover`} />
  ) : (
    <Avatar name={name} className={className} />
  );
}
