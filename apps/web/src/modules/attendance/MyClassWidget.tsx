import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  ATTENDANCE_STATUS_LABEL,
  ATTENDANCE_STATUS_SHORT,
  type ClosedDay,
  type MyClass,
  type MyClassSection,
} from '@usms/shared';
import { Badge, Button, Skeleton, cn } from '@usms/ui';
import { formatDate } from '../../lib/format';
import { useMyClass } from './api';
import { STATUS_TONE } from './tone';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/attendance';
const SHOW = 5;

const closedText = (c: ClosedDay) =>
  c.kind === 'weekly'
    ? 'Weekly off today.'
    : c.kind === 'holiday'
      ? `Holiday today: ${c.title}.`
      : 'No academic year covers today.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[0.857rem] font-medium uppercase tracking-wide text-muted">{title}</h3>
      <ul className="flex flex-col gap-1">{children}</ul>
    </section>
  );
}

function Person({
  id,
  name,
  rollNo,
  children,
}: {
  id: string;
  name: string;
  rollNo: number | null;
  children?: ReactNode;
}) {
  return (
    <li>
      <Link
        to={`/students/${id}` as string}
        className="flex min-h-9 touch:min-h-11 items-center gap-2 rounded-[8px] px-1.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className="w-6 shrink-0 text-right font-mono text-[0.857rem] text-muted tabular-nums">
          {rollNo ?? '–'}
        </span>
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {children}
      </Link>
    </li>
  );
}

function More({ n }: { n: number }) {
  return n > 0 ? <li className="px-1.5 text-[0.857rem] text-muted">and {n} more</li> : null;
}

function Section({ s, m }: { s: MyClassSection; m: MyClass }) {
  const c = s.marked?.counts;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">
          {s.classLabel} · {s.sectionName}
          <span className="text-sm font-normal text-muted"> · {plural(s.students, 'student')}</span>
        </span>
        {s.year.percent !== null ? (
          <Link
            to={PAGE}
            search={{ tab: 'register', section: s.sectionId } as never}
            className="text-[0.929rem] text-muted underline"
          >
            {s.year.percent} % this year
          </Link>
        ) : null}
      </div>

      {m.closed ? (
        <p className="text-sm text-muted">{closedText(m.closed)}</p>
      ) : c ? (
        <p className="text-sm">
          Today: {c.present + c.late + c.half_day} in
          {c.absent ? `, ${c.absent} absent` : ''}
          {c.leave ? `, ${c.leave} on leave` : ''}
        </p>
      ) : s.students ? (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warning">Not marked yet</Badge>
          <Button asChild size="sm">
            <Link to={PAGE} search={{ date: m.today, section: s.sectionId } as never}>
              Take attendance
            </Link>
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted">No students in this section yet.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {s.away.length ? (
          <Group title="Away today">
            {s.away.slice(0, SHOW).map((a) => (
              <Person key={a.studentId} id={a.studentId} name={a.name} rollNo={a.rollNo}>
                <span
                  className={cn(
                    'rounded-[6px] border px-1.5 text-[0.857rem] font-medium',
                    STATUS_TONE[a.status],
                  )}
                  aria-label={ATTENDANCE_STATUS_LABEL[a.status]}
                  title={ATTENDANCE_STATUS_LABEL[a.status]}
                >
                  {ATTENDANCE_STATUS_SHORT[a.status]}
                </span>
              </Person>
            ))}
            <More n={s.away.length - SHOW} />
          </Group>
        ) : null}

        {s.onLeave.length || s.upcomingLeave.length ? (
          <Group title="Leave">
            {s.onLeave.slice(0, SHOW).map((l) => (
              <Person key={l.studentId} id={l.studentId} name={l.name} rollNo={l.rollNo}>
                <span className="text-[0.857rem] text-muted">till {formatDate(l.toDate)}</span>
              </Person>
            ))}
            {s.upcomingLeave.slice(0, SHOW).map((l) => (
              <Person key={`u-${l.studentId}`} id={l.studentId} name={l.name} rollNo={l.rollNo}>
                <span className="text-[0.857rem] text-muted">from {formatDate(l.fromDate)}</span>
              </Person>
            ))}
          </Group>
        ) : null}

        {s.year.low.length ? (
          <Group title={`Below ${m.lowPercent} % this year`}>
            {s.year.low.slice(0, SHOW).map((l) => (
              <Person key={l.studentId} id={l.studentId} name={l.name} rollNo={l.rollNo}>
                <span className="text-[0.857rem] font-medium text-danger tabular">
                  {l.percent} %
                </span>
              </Person>
            ))}
            <More n={s.year.low.length - SHOW} />
          </Group>
        ) : null}
      </div>

      {s.pendingLeave ? (
        <Link to={PAGE} search={{ tab: 'leave' } as never} className="text-[0.929rem] underline">
          {plural(s.pendingLeave, 'leave request')} waiting for you
        </Link>
      ) : null}
    </div>
  );
}

/** Dashboard tile for class teachers: my class today, leave, and who is falling behind. */
export default function MyClassWidget() {
  const q = useMyClass();
  if (q.isPending)
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (q.isError)
    return <p className="text-sm text-muted">Your class didn't load. Try again shortly.</p>;
  const m = q.data;
  if (!m.sections.length)
    return (
      <p className="text-sm text-muted">
        {m.closed?.kind === 'no-year'
          ? 'No academic year covers today.'
          : "You aren't class teacher of a section this year. Ask the office to assign you."}
      </p>
    );
  return (
    <div className="flex flex-col gap-5 divide-y divide-border [&>*:not(:first-child)]:pt-5">
      {m.sections.map((s) => (
        <Section key={s.sectionId} s={s} m={m} />
      ))}
    </div>
  );
}
