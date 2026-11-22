import { Link } from '@tanstack/react-router';
import { Skeleton } from '@usms/ui';
import { useStudents } from '../api';

const LIST: string = '/students';

/** Dashboard tile: a teacher's own class, or the school's active count for office staff. */
export default function StudentsWidget() {
  const q = useStudents({ page: 1, pageSize: 1, status: 'active' });
  if (q.isLoading) return <Skeleton className="h-14 w-full" />;
  const d = q.data;
  if (!d) return <p className="text-sm text-muted">Couldn't load students.</p>;
  const own = d.scope.kind === 'own-class';
  return (
    <Link to={LIST} className="flex flex-col gap-1 rounded-[var(--radius-input)] hover:opacity-80">
      <span className="text-3xl font-semibold tabular">{d.total}</span>
      <span className="text-sm text-muted">
        {own
          ? d.scope.sections.length
            ? `in ${d.scope.sections.map((s) => s.label).join(', ')}`
            : 'No class assigned to you yet'
          : `active ${d.total === 1 ? 'student' : 'students'}${d.year ? ` in ${d.year.label}` : ''}`}
      </span>
    </Link>
  );
}
