import { FileText, ImagePlus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import type { ReportCardSettings, ReportCardSettingsPut } from '@usms/shared';
import { Button, Card, ErrorState, Skeleton, Switch, cn, toast } from '@usms/ui';
import { useReportCardImage, useReportCardSettings, useSaveReportCardSettings } from './api';

/**
 * What the school prints on its report cards (exams slice 7, exams.md §13 (14)–(17)):
 * attendance, class teacher remarks, rank, signature lines or the principal's signature, logo.
 */
export default function ReportCardSettingsCard() {
  const q = useReportCardSettings();
  if (q.isPending) return <Skeleton className="h-48 w-full rounded-[10px]" />;
  if (q.isError)
    return (
      <Card className="p-4">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  return <Settings s={q.data} />;
}

function Settings({ s }: { s: ReportCardSettings }) {
  const save = useSaveReportCardSettings();
  const put = (patch: Partial<ReportCardSettingsPut>, done: string) =>
    save.mutate(
      {
        showAttendance: s.showAttendance,
        showRemarks: s.showRemarks,
        showRank: s.showRank,
        signature: s.signature,
        ...patch,
      },
      {
        onSuccess: () => toast.success(done),
        onError: (e) => toast.error('Not saved', { description: e.message }),
      },
    );
  const toggles: Array<[keyof ReportCardSettingsPut & `show${string}`, string, string]> = [
    ['showAttendance', 'Attendance', 'Days attended up to the last paper of the result'],
    ['showRemarks', "Class teacher's remarks", 'Written per student on the result sheet'],
    ['showRank', 'Rank in section', 'By overall %; equal % share a rank'],
  ];

  return (
    <Card className="flex flex-col gap-4 p-4" aria-labelledby="report-card-settings">
      <div className="flex flex-col gap-1">
        <h2 id="report-card-settings" className="flex items-center gap-2 font-semibold">
          <FileText className="size-4 text-muted" aria-hidden /> Report card
        </h2>
        <p className="text-sm text-muted">
          Every card shows the school's name and address, each subject's marks or % and grade, the
          overall % and grade, and Pass / Compartment / Fail. Choose what else it shows.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {toggles.map(([key, label, hint]) => (
          <label key={key} className="flex items-start gap-2 text-sm">
            <Switch
              checked={s[key]}
              disabled={!s.canManage || save.isPending}
              onCheckedChange={(v) =>
                put({ [key]: v }, v ? `${label}: on the card` : `${label}: off the card`)
              }
              aria-describedby={`${key}-hint`}
            />
            <span className="flex flex-col">
              <span className="font-medium">{label}</span>
              <span id={`${key}-hint`} className="text-xs text-muted">
                {hint}
              </span>
            </span>
          </label>
        ))}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Principal's signature</legend>
        <div role="radiogroup" aria-label="Signature" className="flex flex-wrap gap-2">
          {(
            [
              ['lines', 'Blank lines to sign by hand'],
              ['image', 'Print the uploaded signature'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={s.signature === value}
              disabled={!s.canManage || save.isPending || (value === 'image' && !s.signatureUrl)}
              onClick={() =>
                put(
                  { signature: value },
                  value === 'image' ? 'Signature printed' : 'Signature lines',
                )
              }
              className={cn(
                'rounded-[var(--radius-input)] border px-3 py-2 text-sm disabled:opacity-50 touch:min-h-11',
                s.signature === value
                  ? 'border-brand bg-brand/10 text-brand-text'
                  : 'border-border',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {!s.signatureUrl ? (
          <p className="text-xs text-muted">Upload a signature to print it.</p>
        ) : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <ImageSlot
          image="logo"
          label="School logo"
          hint="On every document the school prints"
          url={s.logoUrl}
          canManage={s.canManage}
        />
        <ImageSlot
          image="signature"
          label="Principal's signature"
          hint="Dark ink on white, cropped close"
          url={s.signatureUrl}
          canManage={s.canManage && s.signature !== 'image'}
          canUpload={s.canManage}
        />
      </div>
      {!s.canManage ? (
        <p className="text-xs text-muted">Only the principal changes the report card.</p>
      ) : null}
    </Card>
  );
}

function ImageSlot({
  image,
  label,
  hint,
  url,
  canManage,
  canUpload = canManage,
}: {
  image: 'logo' | 'signature';
  label: string;
  hint: string;
  url: string | null;
  /** May remove it. */
  canManage: boolean;
  canUpload?: boolean;
}) {
  const m = useReportCardImage(image);
  const input = useRef<HTMLInputElement>(null);
  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type))
      return toast.error('Use a PNG or JPG image.');
    if (file.size > 2 * 1024 * 1024) return toast.error('The image is larger than 2 MB.');
    m.mutate(file, {
      onSuccess: () => toast.success(`${label} saved`),
      onError: (e) => toast.error('Not saved', { description: e.message }),
    });
  };
  return (
    <div className="flex items-center gap-3 rounded-[var(--radius-input)] border border-border p-3">
      <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded bg-white">
        {url ? (
          <img src={url} alt={label} className="max-h-full max-w-full object-contain" />
        ) : (
          <ImagePlus className="size-5 text-muted" aria-hidden />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted">{hint} · PNG or JPG, up to 2 MB</span>
        {canUpload ? (
          <span className="flex gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg"
              className="sr-only"
              aria-label={`Upload ${label.toLowerCase()}`}
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              size="sm"
              variant="outline"
              loading={m.isPending}
              onClick={() => input.current?.click()}
            >
              {url ? 'Replace' : 'Upload'}
            </Button>
            {url && canManage ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${label.toLowerCase()}`}
                disabled={m.isPending}
                onClick={() =>
                  m.mutate(null, {
                    onSuccess: () => toast.success(`${label} removed`),
                    onError: (e) => toast.error('Not removed', { description: e.message }),
                  })
                }
              >
                <Trash2 />
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}
