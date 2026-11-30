import type { EventAudiences } from '@usms/shared';

const chip =
  'flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm has-[:checked]:border-brand has-[:focus-visible]:shadow-focus';

/** Tick a whole class or single sections of the current year. */
export function SectionPicker({
  audiences,
  value,
  onChange,
  error,
}: {
  audiences: EventAudiences | undefined;
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  const toggle = (ids: string[], on: boolean) =>
    onChange(on ? [...new Set([...value, ...ids])] : value.filter((id) => !ids.includes(id)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-[0.929rem] font-medium">Which classes</legend>
      {!audiences ? (
        <span className="text-sm text-muted">Loading classes…</span>
      ) : !audiences.classes.length ? (
        <span className="text-sm text-muted">No classes in the current academic year yet.</span>
      ) : (
        audiences.classes.map((c) => {
          const ids = c.sections.map((x) => x.id);
          const all = ids.every((id) => value.includes(id));
          return (
            <div key={c.classLabel} className="flex flex-wrap items-center gap-2">
              <label className={`${chip} min-w-28 font-medium`}>
                <input
                  type="checkbox"
                  checked={all}
                  onChange={() => toggle(ids, !all)}
                  className="size-4 accent-[var(--color-brand)]"
                />
                {c.classLabel}
              </label>
              {c.sections.length > 1
                ? c.sections.map((x) => (
                    <label key={x.id} className={chip}>
                      <input
                        type="checkbox"
                        checked={value.includes(x.id)}
                        onChange={(e) => toggle([x.id], e.target.checked)}
                        className="size-4 accent-[var(--color-brand)]"
                        aria-label={`${c.classLabel} section ${x.name}`}
                      />
                      {x.name}
                    </label>
                  ))
                : null}
            </div>
          );
        })
      )}
      <p className="text-[0.929rem] text-muted">
        All staff see it; parents only if their child is in these sections now.
      </p>
      {error ? (
        <p className="text-[0.929rem] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
