import type { NoticeAudiences } from '@usms/shared';

/** Class + section checkboxes of the current year (ticking a class ticks all its sections). */
export function SectionPicker({
  classes,
  value,
  onChange,
  error,
  hint,
}: {
  classes: NoticeAudiences['classes'] | undefined;
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
  hint: string;
}) {
  const toggle = (ids: string[], on: boolean) =>
    onChange(on ? [...new Set([...value, ...ids])] : value.filter((x) => !ids.includes(x)));
  return (
    <div className="flex flex-col gap-2">
      {classes ? (
        classes.length ? (
          classes.map((c) => {
            const ids = c.sections.map((x) => x.id);
            const all = ids.every((id) => value.includes(id));
            return (
              <div key={c.classLabel} className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-10 min-w-28 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm font-medium has-[:checked]:border-brand has-[:focus-visible]:shadow-focus">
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
                      <label
                        key={x.id}
                        className="flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border px-3 text-sm has-[:checked]:border-brand has-[:focus-visible]:shadow-focus"
                      >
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
        ) : (
          <span className="text-sm text-muted">No classes in the current academic year yet.</span>
        )
      ) : (
        <span className="text-sm text-muted">Loading classes…</span>
      )}
      <p className="text-[0.929rem] text-muted">{hint}</p>
      {error ? (
        <p className="text-[0.929rem] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
