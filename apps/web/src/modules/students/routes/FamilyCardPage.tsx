import { t } from '../../../lib/i18n';
import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@usms/ui';
import { ChildCardAlone, useChildCards } from '../../../app/ChildCards';
import { useMyChildren } from '../api';
import { ChildSwitcher, useFamilyChild } from './ChildSwitcher';

/**
 * A card of the parent home on a page of its own (#87): the phone bar's Diary and Homework open
 * here instead of scrolling the home. The same child as on the home, and the switcher above.
 */
export default function FamilyCardPage() {
  const { card: id } = useParams({ strict: false }) as { card?: string };
  const q = useMyChildren();
  const cards = useChildCards();
  const [child, pick] = useFamilyChild(q.data?.data ?? []);
  const card = cards.find(([key]) => key === id)?.[1];
  const title = card
    ? t(card.quick?.label ?? card.fold?.label ?? card.tab?.label ?? 'My children')
    : t('My children');

  const back = (
    <Link
      to={'/family' as string}
      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted hover:text-text"
    >
      <ArrowLeft className="size-4" aria-hidden /> {t('Home')}
    </Link>
  );

  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) {
    return (
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4" aria-busy>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  const kids = q.data.data;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5">
      <PageHeader title={title} back={back} />
      {!card ? (
        <Card>
          <EmptyState icon={<GraduationCap />} title={t('Not available')}>
            {t('Your school has not turned this on for you.')}
          </EmptyState>
        </Card>
      ) : !child ? (
        <Card>
          <EmptyState icon={<GraduationCap />} title={t('No children linked yet')}>
            {t('Ask the school office to check that your mobile number is on your child’s record.')}
          </EmptyState>
        </Card>
      ) : (
        <>
          <ChildSwitcher kids={kids} child={child} onPick={pick} />
          <ChildCardAlone
            key={`${id}-${child.id}`}
            id={id!}
            card={card}
            studentId={child.id}
            firstName={child.firstName}
          />
        </>
      )}
    </div>
  );
}
