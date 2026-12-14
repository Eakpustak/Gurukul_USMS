import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { HeartPulse, Siren } from 'lucide-react';
import { STUDENTS_PERMISSIONS } from '@usms/shared';
import { Badge, Card, EmptyState, ErrorState, Skeleton, cn, inputClass } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { useHealthAlerts } from '../api';
import { HealthTabs } from './HealthTabs';

/** A section's children with their health alerts and emergency steps (health.md slice 1). */
export default function HealthAlertsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { section?: string };
  const q = useHealthAlerts(search.section);
  const canOpen = useCan(STUDENTS_PERMISSIONS.studentRead);
  const d = q.data;
  const pick = (id: string) =>
    void navigate({ to: '/student-health' as never, search: { section: id } as never });
  const withAlert = d?.students.filter((s) => s.alert || s.emergency) ?? [];
  const without = d?.students.filter((s) => !s.alert && !s.emergency) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Health alerts</h1>
          <p className="text-sm text-muted">
            Children who need care in class, and what to do in an emergency. The school nurse keeps
            the full records.
          </p>
        </div>
        {d && d.sections.length > 1 ? (
          <label className="flex items-center gap-2 text-sm">
            <span>Section</span>
            <select
              className={cn(inputClass, 'h-9 w-auto py-0')}
              value={d.sectionId ?? ''}
              onChange={(e) => pick(e.target.value)}
            >
              {d.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </header>
      <HealthTabs />

      {q.isError ? (
        <Card>
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        </Card>
      ) : !d ? (
        <Skeleton className="h-64" />
      ) : !d.sectionId ? (
        <Card>
          <EmptyState icon={<HeartPulse />} title="No sections to show">
            You see health alerts for the sections you teach in this academic year.
          </EmptyState>
        </Card>
      ) : (
        <>
          <section aria-labelledby="with-alert" className="flex flex-col gap-3">
            <h2 id="with-alert" className="flex items-center gap-2 font-semibold">
              <Siren aria-hidden className="size-4 text-danger" />
              {withAlert.length
                ? `${withAlert.length} ${withAlert.length === 1 ? 'child' : 'children'} with a health alert`
                : 'No health alerts in this section'}
            </h2>
            {withAlert.length ? (
              <ul className="grid gap-3 md:grid-cols-2">
                {withAlert.map((s) => (
                  <li key={s.id}>
                    <Card className="flex h-full flex-col gap-2 border-danger/30 p-4">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {canOpen ? (
                          <Link
                            to={`/students/${s.id}` as string}
                            className="hover:underline focus-visible:underline"
                          >
                            {s.name}
                          </Link>
                        ) : (
                          s.name
                        )}
                        {s.rollNo !== null ? (
                          <span className="text-xs font-normal tabular-nums text-muted">
                            Roll {s.rollNo}
                          </span>
                        ) : null}
                      </p>
                      {s.alert ? (
                        <p className="text-sm font-medium text-danger">{s.alert}</p>
                      ) : null}
                      {s.emergency ? (
                        <div className="rounded-lg bg-surface-2 p-3 text-sm">
                          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">
                            In an emergency
                          </p>
                          <p className="whitespace-pre-line">{s.emergency}</p>
                        </div>
                      ) : null}
                    </Card>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {without.length ? (
            <section aria-labelledby="no-alert" className="flex flex-col gap-2">
              <h2 id="no-alert" className="text-sm font-medium text-muted">
                No alert ({without.length})
              </h2>
              <ul className="flex flex-wrap gap-2">
                {without.map((s) => (
                  <li key={s.id}>
                    <Badge tone="outline">{s.name}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
