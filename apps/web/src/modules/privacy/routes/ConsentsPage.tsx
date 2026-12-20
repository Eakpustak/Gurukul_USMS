import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { CONSENT_STATE_LABEL } from '@usms/shared';
import { Badge, Card, EmptyState, ErrorState, Skeleton, Select, TableScroll } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useConsentRegister } from '../api';
import { CONSENT_TONE } from '../ConsentsPanel';
import { PrivacyTabs } from './PrivacyTabs';

/** Consent register: a section's children, one column per purpose (privacy.md §4). */
export default function ConsentsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { section?: string };
  const q = useConsentRegister(search.section);
  const d = q.data;
  const waiting = d?.students.filter((s) => s.needsAnswer).length ?? 0;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Consents</h1>
          <p className="text-sm text-muted">
            What parents agreed to for each child. They answer in the parent app; paper forms are
            entered on the child’s profile.
          </p>
        </div>
        {d && d.sections.length > 1 ? (
          <label className="flex items-center gap-2 text-sm">
            <span>Section</span>
            <Select
              className="h-9 w-auto py-0"
              value={d.sectionId ?? ''}
              onChange={(e) =>
                void navigate({
                  to: '/privacy' as never,
                  search: { section: e.target.value } as never,
                })
              }
            >
              {d.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
      </header>
      <PrivacyTabs />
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
      ) : !d.notice ? (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="No privacy notice yet">
            Parents can’t be asked until the principal publishes the school’s privacy notice.
          </EmptyState>
        </Card>
      ) : !d.students.length ? (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="No students here">
            Choose another section, or add students first.
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <p className="border-b border-border px-5 py-3 text-sm text-muted">
            {waiting
              ? `${waiting} of ${d.students.length} still to answer notice version ${d.notice.version}.`
              : `Everyone has answered notice version ${d.notice.version}.`}
          </p>
          <TableScroll>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th scope="col" className="px-5 py-2 font-medium">
                    Student
                  </th>
                  {d.purposes.map((p) => (
                    <th key={p.key} scope="col" className="px-3 py-2 font-medium">
                      {p.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.students.map((s) => (
                  <tr key={s.studentId} className="border-b border-border last:border-0">
                    <th scope="row" className="px-5 py-2 text-left font-normal">
                      <Link
                        to={'/students/$id' as never}
                        params={{ id: s.studentId } as never}
                        className="font-medium hover:underline"
                      >
                        {s.name}
                      </Link>
                      <span className="block text-xs text-muted">
                        {s.admissionNo}
                        {s.needsAnswer ? ' · to answer' : ''}
                      </span>
                    </th>
                    {s.states.map((state, i) => (
                      <td key={d.purposes[i]!.key} className="px-3 py-2">
                        <Badge tone={CONSENT_TONE[state]}>{CONSENT_STATE_LABEL[state]}</Badge>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
    </div>
  );
}
