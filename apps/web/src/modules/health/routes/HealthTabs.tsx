import { Link } from '@tanstack/react-router';
import { HEALTH_PERMISSIONS } from '@usms/shared';
import { cn } from '@usms/ui';
import { useCan } from '../../../lib/bootstrap';
import { useHealthSuggestions } from '../api';

/** Health alerts | Parent suggestions (the second only for the nurse and principal). */
export function HealthTabs() {
  const review = useCan(HEALTH_PERMISSIONS.suggestionReview);
  if (!review) return null;
  return <Tabs />;
}

function Tabs() {
  const q = useHealthSuggestions();
  const waiting = q.data?.pending.length ?? 0;
  const tabs = [
    ['/student-health', 'Health alerts'],
    [
      '/student-health/suggestions',
      waiting ? `Parent suggestions (${waiting})` : 'Parent suggestions',
    ],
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
