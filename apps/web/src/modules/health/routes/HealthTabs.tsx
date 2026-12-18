import { Link } from '@tanstack/react-router';
import { HEALTH_PERMISSIONS } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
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
  return (
    <nav aria-label="Health" className="flex gap-1 border-b border-border">
      {tabs.map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted transition-colors hover:text-text"
          activeProps={{ className: cn('!border-brand font-medium !text-text') }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
