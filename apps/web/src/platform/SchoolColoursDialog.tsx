import { useState, type CSSProperties } from 'react';
import { Bell, CalendarDays } from 'lucide-react';
import {
  HexColourSchema,
  SCHOOL_COLOUR_PRESETS,
  schoolColourTokens,
  type PlatformSchool,
  type SchoolColours,
  type ThemeMode,
} from '@usms/shared';
import { Badge, Button, Dialog, DialogContent, Input, cn, toast } from '@usms/ui';
import { useUpdateSchool } from './api';

const ROLES: ReadonlyArray<{ key: keyof SchoolColours; label: string; use: string }> = [
  { key: 'primary', label: 'Primary', use: 'Buttons, links and switches' },
  { key: 'secondary', label: 'Secondary', use: 'The page you are on, in the menu' },
  { key: 'tertiary', label: 'Tertiary', use: 'Cards on the dashboard and parent home' },
];
const same = (a: SchoolColours, b: SchoolColours) => ROLES.every(({ key }) => a[key] === b[key]);

/** A school's primary, secondary and tertiary colours (ADR-028), with a preview in both themes. */
export function SchoolColoursDialog({
  school,
  onClose,
}: {
  school: PlatformSchool;
  onClose: () => void;
}) {
  const update = useUpdateSchool();
  // What is typed; the preview and Save use it once all three are whole colours.
  const [typed, setTyped] = useState<SchoolColours>(
    school.colours ?? SCHOOL_COLOUR_PRESETS[0]!.colours,
  );
  const ok = (v: string) => HexColourSchema.safeParse(v).success;
  const valid = ROLES.every(({ key }) => ok(typed[key]));
  const save = (colours: SchoolColours | null) =>
    update.mutate(
      { id: school.id, colours },
      {
        onSuccess: () => {
          toast.success(colours ? 'Colours saved' : 'Back to EakPustak’s colours');
          onClose();
        },
      },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="School colours"
        description={`What everyone at ${school.name} sees, staff and parents. They pick up a change the next time they open the app.`}
        footer={
          <>
            {school.colours ? (
              <Button
                variant="ghost"
                className="mr-auto"
                disabled={update.isPending}
                onClick={() => save(null)}
              >
                Use EakPustak’s colours
              </Button>
            ) : null}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!valid}
              loading={update.isPending}
              onClick={() => save(typed)}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5 text-sm">
          <div
            role="group"
            aria-label="Ready-made schemes"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {SCHOOL_COLOUR_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                aria-pressed={same(p.colours, typed)}
                onClick={() => setTyped(p.colours)}
                className={cn(
                  'flex min-h-10 items-center gap-2 rounded-[var(--radius-input)] border px-2.5 text-left hover:bg-surface-2',
                  same(p.colours, typed)
                    ? 'border-brand ring-1 ring-brand'
                    : 'border-border-strong',
                )}
              >
                <span aria-hidden className="flex shrink-0 -space-x-1">
                  {ROLES.map(({ key }) => (
                    <span
                      key={key}
                      className="size-4 rounded-full border border-surface-1"
                      style={{ background: p.colours[key] }}
                    />
                  ))}
                </span>
                {p.name}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            {ROLES.map(({ key, label, use }) => (
              <div key={key} className="flex flex-wrap items-center gap-3">
                <input
                  type="color"
                  aria-label={`Pick the ${label.toLowerCase()} colour`}
                  value={ok(typed[key]) ? typed[key] : '#000000'}
                  onChange={(e) => setTyped((c) => ({ ...c, [key]: e.target.value }))}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-[var(--radius-input)] border border-border-strong bg-surface-1 p-1"
                />
                <span className="min-w-40 flex-1">
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted">{use}</span>
                </span>
                <Input
                  aria-label={`${label} colour code`}
                  aria-invalid={!ok(typed[key])}
                  value={typed[key]}
                  maxLength={7}
                  spellCheck={false}
                  onChange={(e) => setTyped((c) => ({ ...c, [key]: e.target.value.trim() }))}
                  className="w-28 font-mono"
                />
              </div>
            ))}
            {valid ? null : (
              <p role="alert" className="text-danger">
                Write each colour as # and six letters or digits, like #1d4ed8.
              </p>
            )}
          </div>

          {valid ? (
            <div className="grid gap-3">
              <Preview mode="light" colours={typed} />
              <Preview mode="dark" colours={typed} />
            </div>
          ) : null}
          <p className="text-muted">
            Shades are made lighter or darker where needed so text stays easy to read. Green, amber
            and red keep their meaning (paid, due, absent).
          </p>
          {update.error ? (
            <p role="alert" className="text-danger">
              {update.error.message}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Preview({ mode, colours }: { mode: ThemeMode; colours: SchoolColours }) {
  return (
    <div
      data-theme={mode}
      aria-label={`Preview, ${mode} theme`}
      role="img"
      style={schoolColourTokens(colours, mode) as CSSProperties}
      className="flex gap-3 rounded-[var(--radius-card)] border border-border bg-bg p-3 text-xs text-text"
    >
      <span className="flex w-20 shrink-0 flex-col gap-1">
        <span className="rounded-[var(--radius-input)] bg-nav-active px-2 py-1.5 font-medium text-nav-active-text">
          Students
        </span>
        <span className="px-2 py-1.5 text-muted">Fees</span>
        <span className="px-2 py-1.5 text-muted">Exams</span>
      </span>
      <span data-accent-cards className="flex min-w-0 flex-1 flex-col items-start">
        <span
          data-card
          className="flex w-full flex-col items-start gap-2 rounded-[var(--radius-card)] border border-border bg-surface-1 p-2.5"
        >
          <span className="flex items-center gap-1.5 text-muted">
            <CalendarDays className="size-3.5 text-card-icon" /> Today
          </span>
          <Badge tone="brand">
            <Bell /> 3 new
          </Badge>
          <span className="rounded-[var(--radius-input)] bg-brand px-2.5 py-1 font-medium text-on-brand">
            Collect fees
          </span>
        </span>
      </span>
    </div>
  );
}
