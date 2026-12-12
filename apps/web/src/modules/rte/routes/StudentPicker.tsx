import { useEffect, useState } from 'react';
import { Button, Field, Input } from '@usms/ui';
import { useStudentSearch } from '../api';

export interface PickedStudent {
  id: string;
  name: string;
  admissionNo: string;
  placement: string | null;
}

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Find a current student by name or admission no. (students HTTP API). */
export function StudentPicker({
  value,
  onChange,
  error,
}: {
  value: PickedStudent | null;
  onChange: (s: PickedStudent | null) => void;
  error?: string;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useStudentSearch(q);
  if (value)
    return (
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border p-3 text-sm">
        <div>
          <p className="font-medium">{value.name}</p>
          <p className="text-xs text-muted">
            {value.admissionNo}
            {value.placement ? ` · ${value.placement}` : ''}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setText('');
            onChange(null);
          }}
        >
          Change
        </Button>
      </div>
    );
  return (
    <Field label="Student" hint="Name or admission no." error={error}>
      {(p) => (
        <div className="flex flex-col gap-2">
          <Input
            {...p}
            autoFocus
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {q.length >= 2 ? (
            <ul className="flex max-h-56 flex-col overflow-y-auto rounded-[var(--radius-input)] border border-border">
              {results.isLoading ? (
                <li className="p-3 text-sm text-muted">Searching…</li>
              ) : results.data?.data.length ? (
                results.data.data.map((s) => {
                  const placement = s.placement
                    ? `${s.placement.classLabel} ${s.placement.sectionName}`
                    : null;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="flex w-full flex-col items-start border-b border-border/70 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                        onClick={() =>
                          onChange({
                            id: s.id,
                            name: s.name,
                            admissionNo: s.admissionNo,
                            placement,
                          })
                        }
                      >
                        <span className="text-sm font-medium">{s.name}</span>
                        <span className="text-xs text-muted">
                          {s.admissionNo}
                          {placement ? ` · ${placement}` : ''}
                        </span>
                      </button>
                    </li>
                  );
                })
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
