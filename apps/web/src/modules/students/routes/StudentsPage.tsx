import { Link, useNavigate } from '@tanstack/react-router';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  ClipboardCheck,
  IdCard,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  STUDENT_STATUS_LABEL,
  STUDENT_STATUSES,
  STUDENTS_PERMISSIONS,
  type StudentListItem,
} from '@usms/shared';
import {
  Avatar,
  Badge,
  Button,
  Card,
  cn,
  EmptyState,
  ErrorState,
  inputClass,
  Skeleton,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { useClassOptions, useStudents, useCorrections } from '../api';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const ADMIT: string = '/students/new';
const IMPORT: string = '/students/import';
const PROMOTE: string = '/students/promote';
const ID_CARDS: string = '/students/id-cards';
const CORRECTIONS: string = '/students/corrections';
const SETTINGS: string = '/settings';
const CLASSES: string = '/classes';
const profile = (id: string): string => `/students/${id}`;

const PAGE_SIZE = 25;
type Status = (typeof STUDENT_STATUSES)[number] | 'all';

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const formatPhone = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;

export default function StudentsPage() {
  const canManage = useCan(STUDENTS_PERMISSIONS.studentManage);
  // Link only; the import lives in the data-tools module (web modules don't import each other).
  const canImport = useCan('data-tools:import:create');
  const canReview = useCan(STUDENTS_PERMISSIONS.correctionReview);
  const canRequest = useCan(STUDENTS_PERMISSIONS.correctionCreate);
  const corrections = useCorrections({ status: 'pending' }, canReview || canRequest);
  const waiting = corrections.data?.pendingCount ?? 0;
  const navigate = useNavigate();
  const classes = useClassOptions();
  const [text, setText] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [status, setStatus] = useState<Status>('active');
  const [page, setPage] = useState(1);
  const q = useDebounced(text.trim());

  // Any filter change goes back to page 1.
  useEffect(() => setPage(1), [q, classId, sectionId, status]);

  const list = useStudents({
    q: q || undefined,
    classId: classId || undefined,
    sectionId: sectionId || undefined,
    status,
    page,
    pageSize: PAGE_SIZE,
  });
  const sections = useMemo(
    () => classes.data?.data.find((c) => c.id === classId)?.sections ?? [],
    [classes.data, classId],
  );
  const filtered = Boolean(q || classId || sectionId || status !== 'active');
  const data = list.data;
  const from = data && data.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.pageSize) : 0;

  const own = data?.scope.kind === 'own-class' ? data.scope.sections : null;
  const noYear = classes.data && !classes.data.year;
  const noClasses = classes.data?.year && classes.data.data.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-3 text-[2rem] font-semibold">
            Students
            {data?.year ? <Badge tone="outline">{data.year.label}</Badge> : null}
          </h1>
          <p className="text-muted">
            {own
              ? own.length
                ? `Your ${own.length === 1 ? 'class' : 'classes'}: ${own.map((x) => x.label).join(', ')}.`
                : "You don't teach a section this year."
              : data && !filtered
                ? `${data.total} active ${data.total === 1 ? 'student' : 'students'}.`
                : 'The student register: search by name, admission no. or a parent’s phone.'}
          </p>
        </div>
        {(canReview || canRequest) && !canManage ? (
          <Button asChild variant="ghost">
            <Link to={CORRECTIONS}>
              <ClipboardCheck /> Corrections
              {waiting ? <Badge tone="warning">{waiting}</Badge> : null}
            </Link>
          </Button>
        ) : null}
        {canManage && !noYear && !noClasses ? (
          <div className="flex flex-wrap gap-2">
            {canReview || canRequest ? (
              <Button asChild variant="ghost">
                <Link to={CORRECTIONS}>
                  <ClipboardCheck /> Corrections
                  {waiting ? <Badge tone="warning">{waiting}</Badge> : null}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="ghost">
              <Link to={ID_CARDS}>
                <IdCard /> ID cards
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link to={PROMOTE}>
                <ArrowUpRight /> Promote
              </Link>
            </Button>
            {canImport ? (
              <Button asChild variant="outline">
                <Link to={IMPORT}>
                  <Upload /> Import
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="primary">
              <Link to={ADMIT}>
                <Plus /> Admit student
              </Link>
            </Button>
          </div>
        ) : null}
      </header>

      {noYear || noClasses ? (
        <Card>
          <EmptyState
            icon={<GraduationCap />}
            title={noYear ? 'Set the academic year first' : 'Set up classes first'}
            action={
              <Button asChild variant="primary">
                <Link to={noYear ? SETTINGS : CLASSES}>
                  {noYear ? 'Open settings' : 'Open classes'}
                </Link>
              </Button>
            }
          >
            {noYear
              ? 'Students are admitted into a class for an academic year.'
              : `Admissions need a class and section for ${classes.data?.year?.label ?? 'this year'}.`}
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-2 border-b border-border p-3 lg:flex-row lg:items-center">
            <label className="relative flex-1 lg:max-w-sm">
              <span className="sr-only">Search students</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden
              />
              <input
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Name, admission no. or parent’s phone"
                className={cn(inputClass, 'h-9 pl-9')}
              />
            </label>
            <div className="grid grid-cols-3 gap-2 lg:flex">
              {own ? (
                own.length > 1 ? (
                  <select
                    aria-label="Section"
                    value={sectionId}
                    onChange={(e) => setSectionId(e.target.value)}
                    className={cn(inputClass, 'col-span-2 h-9 lg:w-44')}
                  >
                    <option value="">All my sections</option>
                    {own.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                ) : null
              ) : (
                <>
                  <select
                    aria-label="Class"
                    value={classId}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setSectionId('');
                    }}
                    className={cn(inputClass, 'h-9 lg:w-44')}
                  >
                    <option value="">All classes</option>
                    {classes.data?.data.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Section"
                    value={sectionId}
                    disabled={!classId}
                    onChange={(e) => setSectionId(e.target.value)}
                    className={cn(inputClass, 'h-9 lg:w-32')}
                  >
                    <option value="">All sections</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        Section {s.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <select
                aria-label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value as Status)}
                className={cn(inputClass, 'h-9 lg:w-32')}
              >
                {STUDENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STUDENT_STATUS_LABEL[s]}
                  </option>
                ))}
                <option value="all">Everyone</option>
              </select>
            </div>
            {filtered ? (
              <Button
                size="sm"
                variant="ghost"
                className="self-start lg:self-auto"
                onClick={() => {
                  setText('');
                  setClassId('');
                  setSectionId('');
                  setStatus('active');
                }}
              >
                <X /> Clear
              </Button>
            ) : null}
          </div>

          {list.isLoading ? (
            <div className="flex flex-col gap-2 p-4">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : list.error ? (
            <ErrorState
              detail={list.error.message}
              requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
              onRetry={() => void list.refetch()}
            />
          ) : own && own.length === 0 ? (
            <EmptyState icon={<GraduationCap />} title="No class assigned to you">
              Once the office makes you class teacher of a section, its students appear here.
            </EmptyState>
          ) : !data || data.data.length === 0 ? (
            filtered ? (
              <p className="px-4 py-12 text-center text-sm text-muted">
                No students match these filters.
              </p>
            ) : (
              <EmptyState
                icon={<GraduationCap />}
                title="No students yet"
                action={
                  canManage ? (
                    <Button asChild variant="primary">
                      <Link to={ADMIT}>
                        <Plus /> Admit the first student
                      </Link>
                    </Button>
                  ) : undefined
                }
              >
                Admit students one by one, or import a whole class list from Excel.
              </EmptyState>
            )
          ) : (
            <>
              <div className={cn('overflow-x-auto', list.isFetching && 'opacity-70')}>
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Students</caption>
                  <thead>
                    <tr className="border-b border-border text-xs text-muted">
                      <th className="h-10 px-4 font-medium">Adm. no.</th>
                      <th className="h-10 px-4 font-medium">Name</th>
                      <th className="h-10 px-4 font-medium">Class</th>
                      <th className="hidden h-10 px-4 text-right font-medium sm:table-cell">
                        Roll
                      </th>
                      <th className="hidden h-10 px-4 font-medium md:table-cell">
                        Primary contact
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.map((s) => (
                      <Row
                        key={s.id}
                        s={s}
                        yearId={data.year?.id}
                        onOpen={() => void navigate({ to: profile(s.id) })}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-sm text-muted">
                <span className="tabular">
                  {from}–{to} of {data.total}
                </span>
                <div className="flex gap-1">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Next page"
                    disabled={to >= data.total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

function Row({
  s,
  yearId,
  onOpen,
}: {
  s: StudentListItem;
  yearId: string | undefined;
  onOpen: () => void;
}) {
  return (
    <tr
      onClick={onOpen}
      className="cursor-pointer border-b border-border/70 transition-colors last:border-0 hover:bg-surface-2"
    >
      <td className="h-12 px-4 font-mono text-xs text-muted">{s.admissionNo}</td>
      <td className="px-4">
        <span className="flex items-center gap-2.5">
          {s.photoUrl ? (
            <img src={s.photoUrl} alt="" className="size-7 shrink-0 rounded-full object-cover" />
          ) : (
            <Avatar name={s.name} className="size-7 text-[0.714rem]" />
          )}
          <Link
            to={profile(s.id)}
            onClick={(e) => e.stopPropagation()}
            className="font-medium hover:underline"
          >
            {s.name}
          </Link>
        </span>
        {s.status !== 'active' ? (
          <Badge tone="outline" className="ml-2">
            {STUDENT_STATUS_LABEL[s.status]}
          </Badge>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-4">
        {s.placement ? (
          <>
            {`${s.placement.classLabel}-${s.placement.sectionName}`}
            {yearId && s.placement.yearId !== yearId ? (
              <span className="ml-1.5 text-xs text-muted">joins {s.placement.yearLabel}</span>
            ) : null}
          </>
        ) : (
          <span className="text-muted">Not placed</span>
        )}
      </td>
      <td className="hidden px-4 text-right tabular text-muted sm:table-cell">
        {s.placement?.rollNo ?? '—'}
      </td>
      <td className="hidden px-4 md:table-cell">
        {s.primaryGuardian ? (
          <span>
            {s.primaryGuardian.name}{' '}
            <span className="tabular text-muted">{formatPhone(s.primaryGuardian.phone)}</span>
          </span>
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
    </tr>
  );
}
