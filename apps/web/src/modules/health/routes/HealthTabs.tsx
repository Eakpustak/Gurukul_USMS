import { HEALTH_PERMISSIONS } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';
import { useHealthSuggestions } from '../api';

/** Health alerts | Sick room | Parent suggestions (the last two for the nurse and principal). */
export function HealthTabs() {
  const review = useCan(HEALTH_PERMISSIONS.suggestionReview);
  const visits = useCan(HEALTH_PERMISSIONS.visitRead);
  if (!review && !visits) return null;
  return <Tabs review={review} visits={visits} />;
}

function Tabs({ review, visits }: { review: boolean; visits: boolean }) {
  const q = useHealthSuggestions(review);
  const waiting = q.data?.pending.length ?? 0;
  const tabs = [
    ['/student-health', 'Health alerts'],
    ...(visits ? [['/student-health/visits', 'Sick room'] as const] : []),
    ...(review
      ? [
          [
            '/student-health/suggestions',
            waiting ? `Parent suggestions (${waiting})` : 'Parent suggestions',
          ] as const,
        ]
      : []),
  ] as const;
  return <PageTabs label="Health" tabs={tabs} />;
}
