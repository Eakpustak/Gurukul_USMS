import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, Input } from '@usms/ui';
import { useStudentSearch } from './api';

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export interface PickedStudent {
  id: string;
  name: string;
  admissionNo: string;
}

/** Find a student by name or admission no. (students HTTP API). */
export default function StudentPicker({
  onPick,
  error,
  autoFocus,
  label = 'Student',
}: {
  onPick: (s: PickedStudent) => void;
  error?: string;
  autoFocus?: boolean;
  label?: string;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useStudentSearch(q);

  return (
    <Field label={label} hint="Name or admission no." error={error}>
      {(p) => (
        <div className="flex flex-col gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <Input
              {...p}
              autoFocus={autoFocus}
              className="pl-9"
              value={text}
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          {q.length >= 2 ? (
            <ul className="flex flex-col rounded-[var(--radius-input)] border border-border">
              {results.isLoading ? (
                <li className="p-3 text-sm text-muted">Searching…</li>
              ) : results.data?.data.length ? (
                results.data.data.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start border-b border-border/70 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                      onClick={() => {
                        setText('');
                        onPick({ id: s.id, name: s.name, admissionNo: s.admissionNo });
                      }}
                    >
                      <span className="text-sm font-medium">{s.name}</span>
                      <span className="text-xs text-muted">
                        {s.admissionNo}
                        {s.placement
                          ? ` · ${s.placement.classLabel} ${s.placement.sectionName}`
                          : ''}
                      </span>
                    </button>
                  </li>
                ))
              ) : (
                <li className="p-3 text-sm text-muted">No student matches “{q}”.</li>
              )}
            </ul>
          ) : null}
        </div>
      )}
    </Field>
  );
}
