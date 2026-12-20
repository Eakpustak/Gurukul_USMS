import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, Input, cn } from '@usms/ui';
import { usePickupStudents } from '../api';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

export function Avatar({
  url,
  name,
  className,
}: {
  url: string | null;
  name: string;
  className?: string;
}) {
  return url ? (
    <img
      src={url}
      alt=""
      className={cn('shrink-0 rounded-lg border border-border object-cover', className)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-lg bg-surface-2 font-semibold text-muted',
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Find a current student by name or admission no. (visitors' own lookup). */
export function ChildFinder({ onPick }: { onPick: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(id);
  }, [typed]);
  const found = usePickupStudents(q);
  return (
    <div className="flex flex-col gap-2">
      <Field label="Find a child">
        {(p) => (
          <div className="relative max-w-md">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              {...p}
              type="search"
              className="pl-9"
              placeholder="Name or admission no."
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
      </Field>
      {q.length >= 2 && found.data ? (
        found.data.students.length ? (
          <ul className="flex max-w-md flex-col divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface-1">
            {found.data.students.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"
                  onClick={() => {
                    onPick(s.id);
                    setTyped('');
                  }}
                >
                  <Avatar url={s.photoUrl} name={s.name} className="size-9 text-xs" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block text-xs text-muted">
                      {s.classLabel ?? 'No class'} · Adm. {s.admissionNo}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No current student matches.</p>
        )
      ) : null}
    </div>
  );
}
