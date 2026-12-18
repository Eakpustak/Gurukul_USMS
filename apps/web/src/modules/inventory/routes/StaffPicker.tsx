import { useState } from 'react';
import { Button, Input } from '@usms/ui';
import { useStaffSearch } from '../api';

export type PickedStaff = { id: string; name: string };

/** Find a current staff member by name or employee no. */
export function StaffPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: PickedStaff | null;
  onChange: (s: PickedStaff | null) => void;
}) {
  const [q, setQ] = useState('');
  const s = useStaffSearch(q);
  if (value)
    return (
      <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
        <span>{value.name}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id}
        value={q}
        placeholder="Type 2 letters of a name"
        onChange={(e) => setQ(e.target.value)}
        autoComplete="off"
      />
      {s.data?.data.length ? (
        <ul className="flex flex-col rounded-md border border-border text-sm">
          {s.data.data.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-surface-2"
                onClick={() => onChange({ id: p.id, name: p.name })}
              >
                <span>{p.name}</span>
                <span className="text-muted">{p.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : q.trim().length >= 2 && s.data ? (
        <p className="text-sm text-muted">No current staff match.</p>
      ) : null}
    </div>
  );
}
