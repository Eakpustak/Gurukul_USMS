import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CalendarRange, ImagePlus, Pencil, Plus, QrCode } from 'lucide-react';
import { Link, useRouterState, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  formatNumber,
  NUMBERING_PRESETS,
  RECEIPT_NUMBERING_PRESETS,
  type NumberSeriesKey,
  patternProblems,
  type Reset,
  BOARD_LABEL,
  BOARDS,
  CORE_PERMISSIONS,
  PARENT_LOGIN_METHOD_LABEL,
  PARENT_LOGIN_METHODS,
  type ParentLoginMethod,
  defaultAcademicYear,
  type AcademicYear,
  type SchoolProfile,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
  FormActions,
  Select,
  DateInput,
  PageHeader,
} from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { bootstrapKey, useBootstrap, useCan, useModuleEnabled } from '../../lib/bootstrap';
import { toBase64 } from '../../lib/files';
import { formatDate } from '../../lib/format';
import { PageTabs } from '../../lib/PageTabs';
import { schoolLogoKey, useSchoolLogo } from '../../lib/SchoolLogo';
import { SetupGuideSetting } from '../SetupGuide';
import { useAcademicYears, useNumbering, useSchoolProfile } from '../../lib/queries';

type FieldErrors = Record<string, string>;

/** Maps a problem+json `errors[]` onto form fields. */
function fieldErrors(err: unknown): FieldErrors {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [
      String(e.path ?? '')
        .replace(/^\/?(body\.)?/, '')
        .split(/[./]/)[0],
      e.message,
    ]),
  );
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['settings'] });
    void qc.invalidateQueries({ queryKey: bootstrapKey });
    void qc.invalidateQueries({ queryKey: ['audit'] });
  };
}

const CALENDAR: string = '/calendar';

type Section = 'years' | 'school' | 'signin';

/** Where the setup guide's links (`#profile-h`) land when no tab is named. */
const SECTION_OF_HASH: Record<string, Section> = {
  'years-h': 'years',
  'profile-h': 'school',
  'signin-h': 'signin',
};

export function SettingsPage() {
  const canProfile = useCan(CORE_PERMISSIONS.profileRead);
  const feesOn = useModuleEnabled('fees') === true;
  const canYears = useCan(CORE_PERMISSIONS.yearRead);
  const canSignIn = useCan(CORE_PERMISSIONS.signInManage);
  const canSetup = useCan(CORE_PERMISSIONS.profileManage);
  const search = useSearch({ strict: false }) as { section?: Section };
  const hash = useRouterState({ select: (st) => st.location.hash });
  // Three pages in one: a whole school's settings were six phone screens (UX-020).
  const sections: Array<[Section, string, boolean]> = [
    ['years', 'Academic years', canYears || canProfile],
    ['school', 'School details', canProfile || canSetup],
    ['signin', 'Sign-in', canSignIn],
  ];
  const shown = sections.filter(([, , may]) => may);
  const asked = search.section ?? SECTION_OF_HASH[hash];
  const section = shown.find(([k]) => k === asked)?.[0] ?? shown[0]?.[0];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings">
        Your school's details and academic years. Other modules read these, so set them first.
      </PageHeader>
      <PageTabs
        label="Settings"
        tabs={shown.map(([key, label]) => ({
          to: '/settings',
          label,
          search: { section: key },
          open: key === section,
        }))}
      />
      {section === 'years' ? (
        <>
          {canYears ? <YearsSection /> : null}
          {canProfile ? <NumberingSection seriesKey="admission" /> : null}
          {canProfile && feesOn ? <NumberingSection seriesKey="receipt" /> : null}
        </>
      ) : section === 'school' ? (
        <>
          {canSetup ? <SetupGuideSetting /> : null}
          {canProfile ? <ProfileSection /> : null}
          {canProfile ? <PhoneAppSection /> : null}
        </>
      ) : section === 'signin' ? (
        <SignInSection />
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------- phone app */

function PhoneAppSection() {
  const code = useBootstrap().data?.settings.school.code;
  return (
    <section
      aria-labelledby="phone-app-h"
      className="flex max-w-2xl flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface-1 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div>
        <h2 id="phone-app-h" className="font-medium">
          Android app
        </h2>
        <p className="text-sm text-muted">
          Your school code is <span className="font-mono text-text">{code}</span>. Parents and staff
          type it, or scan it from a poster.
        </p>
      </div>
      <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
        <Link to="/settings/app-poster">
          <QrCode /> Poster
        </Link>
      </Button>
    </section>
  );
}

/* --------------------------------------------------------- parent sign-in */

const METHOD_HINT: Record<ParentLoginMethod, string> = {
  phone_otp: 'A 6-digit code by text message to the number on the guardian’s record.',
  email_otp: 'A 6-digit code by email to the guardian’s email. Guardians need an email.',
  email_password:
    'The office hands over a one-time password; parents type their mobile number or email with it and choose their own password at first sign-in.',
};

/**
 * Which ways parents may sign in at this school (Super Admin). Any mix, at least one. Plus one
 * switch for Google sign-in, which covers staff and parents alike.
 */
function SignInSection() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['settings', 'sign-in'],
    queryFn: () => unwrap(api.GET('/api/v1/settings/sign-in')),
  });
  const [picked, setPicked] = useState<ParentLoginMethod[] | null>(null);
  const [googlePicked, setGooglePicked] = useState<boolean | null>(null);
  const current = picked ?? q.data?.parentMethods ?? [];
  const google = googlePicked ?? q.data?.google ?? false;
  const dirty =
    (picked !== null && picked.join() !== q.data?.parentMethods.join()) ||
    (googlePicked !== null && googlePicked !== q.data?.google);
  const save = useMutation({
    mutationFn: () =>
      unwrap(api.PUT('/api/v1/settings/sign-in', { body: { parentMethods: current, google } })),
    onSuccess: () => {
      setPicked(null);
      setGooglePicked(null);
      toast.success('Sign-in settings saved');
      void qc.invalidateQueries({ queryKey: ['settings', 'sign-in'] });
      void qc.invalidateQueries({ queryKey: ['auth', 'methods'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: (err) => toast.error("That didn't save", { description: err.message }),
  });
  const toggle = (m: ParentLoginMethod) =>
    setPicked(current.includes(m) ? current.filter((x) => x !== m) : [...current, m]);

  return (
    <section aria-labelledby="signin-h" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="signin-h" className="text-lg font-semibold">
          Sign-in
        </h2>
        <p className="text-sm text-muted">
          Choose how parents sign in to the parent app. Staff use email and password, and Google
          when it’s on.
        </p>
      </div>
      <Card>
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="m-5 h-24" />
        ) : (
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-2">
              {PARENT_LOGIN_METHODS.map((m) => (
                <label
                  key={m}
                  className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-input)] border border-border p-3 has-[:checked]:border-brand has-[:focus-visible]:shadow-focus"
                >
                  <input
                    type="checkbox"
                    checked={current.includes(m)}
                    onChange={() => toggle(m)}
                    className="mt-0.5 size-4 accent-[var(--color-brand)]"
                  />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{PARENT_LOGIN_METHOD_LABEL[m]}</span>
                    <span className="text-[0.929rem] text-muted">{METHOD_HINT[m]}</span>
                  </span>
                </label>
              ))}
            </div>
            <label
              className={`flex items-start gap-3 rounded-[var(--radius-input)] border border-border p-3 has-[:checked]:border-brand has-[:focus-visible]:shadow-focus ${
                q.data.googleAvailable || q.data.google
                  ? 'cursor-pointer'
                  : 'cursor-not-allowed opacity-60'
              }`}
            >
              <input
                type="checkbox"
                checked={google}
                disabled={!q.data.googleAvailable && !q.data.google}
                onChange={() => setGooglePicked(!google)}
                className="mt-0.5 size-4 accent-[var(--color-brand)]"
              />
              <span className="flex flex-col">
                <span className="text-sm font-medium">Google (staff and parents)</span>
                <span className="text-[0.929rem] text-muted">
                  {q.data.googleAvailable
                    ? 'Anyone whose login email is a Google account can tap “Continue with Google”. It never creates logins; the office still does.'
                    : 'Not set up on this server yet. Ask whoever runs it to add GOOGLE_CLIENT_ID.'}
                </span>
              </span>
            </label>
            {!current.length ? (
              <p className="text-[0.929rem] text-danger" role="alert">
                Keep at least one way for parents to sign in.
              </p>
            ) : null}
            <FormActions>
              {dirty ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setPicked(null);
                    setGooglePicked(null);
                  }}
                >
                  Undo
                </Button>
              ) : null}
              <Button
                variant="primary"
                disabled={!dirty || !current.length}
                loading={save.isPending}
                onClick={() => save.mutate()}
              >
                Save
              </Button>
            </FormActions>
          </div>
        )}
      </Card>
    </section>
  );
}

/* ---------------------------------------------------------------- profile */

const PROFILE_FIELDS: Array<{
  key: keyof Omit<SchoolProfile, 'updatedAt'>;
  label: string;
  hint?: string;
  type?: string;
  inputMode?: 'tel' | 'email' | 'url' | 'numeric';
  wide?: boolean;
  options?: Array<{ value: string; label: string }>;
}> = [
  { key: 'name', label: 'School name', wide: true },
  {
    key: 'board',
    label: 'Board',
    hint: 'Used for subject starters and, later, grading defaults',
    options: [
      { value: '', label: 'Not set' },
      ...BOARDS.map((b) => ({ value: b, label: BOARD_LABEL[b] })),
    ],
  },
  { key: 'boardName', label: 'Board name', hint: 'Optional, e.g. BSE Odisha' },
  { key: 'address', label: 'Address', wide: true },
  { key: 'affiliationNo', label: 'Board affiliation no.', hint: 'As printed on certificates' },
  { key: 'udiseCode', label: 'UDISE+ code', hint: '11 digits', inputMode: 'numeric' },
  { key: 'phone', label: 'Phone', type: 'tel', inputMode: 'tel' },
  { key: 'email', label: 'Email', type: 'email', inputMode: 'email' },
  { key: 'website', label: 'Website', type: 'url', inputMode: 'url', hint: 'https://…' },
];
type ProfileDraft = Record<(typeof PROFILE_FIELDS)[number]['key'], string>;
const toDraft = (p: SchoolProfile): ProfileDraft =>
  Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, p[f.key] ?? ''])) as ProfileDraft;

function ProfileSection() {
  const q = useSchoolProfile();
  const canEdit = useCan(CORE_PERMISSIONS.profileManage);
  const invalidate = useInvalidate();
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (q.data) setDraft(toDraft(q.data));
  }, [q.data]);

  const original = q.data ? toDraft(q.data) : null;
  const changed =
    draft && original ? PROFILE_FIELDS.filter((f) => draft[f.key] !== original[f.key]) : [];

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PATCH('/api/v1/settings/school', {
          // An empty select means "not set" → null (enums don't accept "").
          body: Object.fromEntries(
            changed.map((f) => [f.key, f.options && !draft![f.key] ? null : draft![f.key]]),
          ),
        }),
      ),
    onSuccess: () => {
      setErrors({});
      toast.success('School profile saved');
      invalidate();
    },
    onError: (err) => {
      const fe = fieldErrors(err);
      setErrors(fe);
      // Field problems are shown next to the field; only toast what has nowhere else to go.
      if (!Object.keys(fe).length)
        toast.error("Profile wasn't saved", { description: err.message });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed.length) save.mutate();
  };

  return (
    <section aria-labelledby="profile-h" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="profile-h" className="text-lg font-semibold">
          School profile
        </h2>
        <p className="text-sm text-muted">
          Shown in the app and on every document the school prints.
        </p>
      </div>
      <LogoCard canEdit={canEdit} />
      <Card>
        {q.isLoading || !draft ? (
          q.error ? (
            <ErrorState
              detail={q.error.message}
              requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
              onRetry={() => void q.refetch()}
            />
          ) : (
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {PROFILE_FIELDS.map((f) => (
                <Skeleton key={f.key} className={f.wide ? 'h-16 sm:col-span-2' : 'h-16'} />
              ))}
            </div>
          )
        ) : (
          <form onSubmit={submit} noValidate>
            <fieldset disabled={!canEdit} className="grid gap-4 p-5 sm:grid-cols-2">
              {PROFILE_FIELDS.map((f) => (
                <div key={f.key} className={f.wide ? 'sm:col-span-2' : undefined}>
                  <Field label={f.label} hint={f.hint} error={errors[f.key]}>
                    {(p) =>
                      f.options ? (
                        <Select
                          {...p}
                          value={draft[f.key]}
                          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                        >
                          {f.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          {...p}
                          type={f.type ?? 'text'}
                          inputMode={f.inputMode}
                          value={draft[f.key]}
                          required={f.key === 'name'}
                          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                        />
                      )
                    }
                  </Field>
                </div>
              ))}
            </fieldset>
            {canEdit ? (
              <FormActions className="items-center px-5 py-3">
                {changed.length ? (
                  <>
                    <span className="mr-auto text-sm text-muted">
                      {changed.length === 1
                        ? '1 unsaved change'
                        : `${changed.length} unsaved changes`}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setDraft(original);
                        setErrors({});
                      }}
                    >
                      Discard
                    </Button>
                  </>
                ) : null}
                <Button
                  type="submit"
                  variant="primary"
                  loading={save.isPending}
                  disabled={!changed.length}
                >
                  Save profile
                </Button>
              </FormActions>
            ) : (
              <p className="border-t border-border px-5 py-3 text-sm text-muted">
                Only Super Admin can edit the school profile.
              </p>
            )}
          </form>
        )}
      </Card>
    </section>
  );
}

/** One logo for every document the school gives out. Saved as soon as it is picked. */
function LogoCard({ canEdit }: { canEdit: boolean }) {
  const q = useSchoolLogo();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: async (file: File | null) =>
      file
        ? unwrap(
            api.PUT('/api/v1/settings/logo', {
              body: { fileName: file.name, file: await toBase64(file) },
            }),
          )
        : unwrap(api.DELETE('/api/v1/settings/logo')),
    onSuccess: (d, file) => {
      qc.setQueryData(schoolLogoKey, d);
      void qc.invalidateQueries({ queryKey: ['exams', 'report-cards', 'settings'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
      toast.success(file ? 'School logo saved' : 'School logo removed');
    },
    onError: (e) => toast.error('Logo not saved', { description: e.message }),
  });
  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      toast.error('Use a PNG or JPG image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('The image is larger than 2 MB.');
      return;
    }
    m.mutate(file);
  };
  const url = q.data?.url;
  return (
    <Card className="flex flex-wrap items-center gap-4 p-5">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-input)] border border-border bg-white">
        {url ? (
          <img src={url} alt="School logo" className="max-h-full max-w-full object-contain" />
        ) : (
          <ImagePlus className="size-6 text-neutral-500" aria-hidden />
        )}
      </div>
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
        <h3 className="font-medium">School logo</h3>
        <p className="text-sm text-muted">
          Prints on receipts, certificates, report cards, hall tickets, ID cards, payslips,
          timetables and privacy papers. PNG or JPG, up to 2 MB.
        </p>
        {q.isError ? (
          <p role="alert" className="text-sm text-danger">
            The logo could not be loaded.
          </p>
        ) : null}
      </div>
      {canEdit ? (
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            aria-label="Upload school logo"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button variant="outline" loading={m.isPending} onClick={() => input.current?.click()}>
            {url ? 'Replace' : 'Upload'}
          </Button>
          {url ? (
            <Button variant="ghost" disabled={m.isPending} onClick={() => m.mutate(null)}>
              Remove
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ years */

/** The year after the latest one, or the April–March year containing today. */
function suggestYear(years: AcademicYear[]) {
  const latest = years[0];
  if (!latest) return defaultAcademicYear();
  const dayAfter = new Date(Date.parse(`${latest.endDate}T00:00:00Z`) + 86_400_000);
  return defaultAcademicYear(dayAfter);
}

function YearsSection() {
  const q = useAcademicYears();
  const canEdit = useCan(CORE_PERMISSIONS.yearManage);
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<AcademicYear | 'new' | null>(null);
  const years = q.data?.data ?? [];

  const makeCurrent = useMutation({
    mutationFn: (y: AcademicYear) =>
      unwrap(api.POST('/api/v1/academic-years/{id}/current', { params: { path: { id: y.id } } })),
    onSuccess: (y) => {
      toast.success(`${y.label} is now the current year`, {
        description: 'Everyone sees it on their next click.',
      });
      invalidate();
    },
    onError: (err) => toast.error("Year wasn't switched", { description: err.message }),
  });

  return (
    <section aria-labelledby="years-h" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="years-h" className="text-lg font-semibold">
            Academic years
          </h2>
          <p className="text-sm text-muted">
            The current year is what classes, attendance and fees use by default.
          </p>
        </div>
        {canEdit && years.length ? (
          <Button variant="outline" onClick={() => setEditing('new')}>
            <Plus /> Add year
          </Button>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        {q.isLoading ? (
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : q.error ? (
          <ErrorState
            detail={q.error.message}
            requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
            onRetry={() => void q.refetch()}
          />
        ) : years.length === 0 ? (
          <EmptyState
            icon={<CalendarRange />}
            title="No academic year yet"
            action={
              canEdit ? (
                <Button variant="primary" onClick={() => setEditing('new')}>
                  <Plus /> Add {defaultAcademicYear().label}
                </Button>
              ) : undefined
            }
          >
            {canEdit
              ? 'Add the year you are in now. It becomes the current year.'
              : 'Ask your admin to add the current academic year.'}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {years.map((y) => (
              <li key={y.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                {/* The dates sit under the name: beside it they ran into "Current" on phones (UX-024). */}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="whitespace-nowrap text-[1.071rem] font-semibold tabular">
                      {y.label}
                    </span>
                    {y.isCurrent ? <Badge tone="brand">Current</Badge> : null}
                  </div>
                  <span className="text-sm text-muted tabular">
                    {formatDate(y.startDate)} – {formatDate(y.endDate)}
                  </span>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link to={CALENDAR} search={{ year: y.id } as never}>
                    <CalendarDays /> Calendar
                  </Link>
                </Button>
                {canEdit ? (
                  <div className="flex items-center gap-1">
                    {!y.isCurrent ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={makeCurrent.isPending && makeCurrent.variables?.id === y.id}
                        onClick={() => makeCurrent.mutate(y)}
                      >
                        Make current
                      </Button>
                    ) : null}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit ${y.label}`}
                      onClick={() => setEditing(y)}
                    >
                      <Pencil />
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <YearDialog
        year={editing}
        suggestion={suggestYear(years)}
        onClose={() => setEditing(null)}
        onSaved={invalidate}
      />
    </section>
  );
}

function YearDialog({
  year,
  suggestion,
  onClose,
  onSaved,
}: {
  year: AcademicYear | 'new' | null;
  suggestion: { label: string; startDate: string; endDate: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = year === 'new';
  const [form, setForm] = useState(suggestion);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (year === null) return;
    setForm(year === 'new' ? suggestion : year);
    setErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the dialog opens
  }, [year]);

  const save = useMutation({
    mutationFn: () =>
      isNew
        ? unwrap(api.POST('/api/v1/academic-years', { body: { ...form, makeCurrent: false } }))
        : unwrap(
            api.PATCH('/api/v1/academic-years/{id}', {
              params: { path: { id: (year as AcademicYear).id } },
              body: form,
            }),
          ),
    onSuccess: (y) => {
      toast.success(isNew ? `${y.label} added` : `${y.label} saved`, {
        description: y.isCurrent && isNew ? "It's now the current year." : undefined,
      });
      onSaved();
      onClose();
    },
    onError: (err) => {
      const fe = fieldErrors(err);
      setErrors(fe);
      setFormError(Object.keys(fe).length ? null : err.message);
    },
  });

  return (
    <Dialog open={year !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={isNew ? 'Add academic year' : `Edit ${(year as AcademicYear | null)?.label ?? ''}`}
        description="Years can't overlap. Most schools in India run April to March."
      >
        <form
          id="year-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Field label="Label" hint="Like 2026-27" error={errors.label}>
            {(p) => (
              <Input
                {...p}
                value={form.label}
                inputMode="numeric"
                autoFocus
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" error={errors.startDate}>
              {(p) => (
                <DateInput
                  {...p}
                  value={form.startDate}
                  onChange={(iso) => setForm({ ...form, startDate: iso })}
                />
              )}
            </Field>
            <Field label="Ends" error={errors.endDate}>
              {(p) => (
                <DateInput
                  {...p}
                  value={form.endDate}
                  onChange={(iso) => setForm({ ...form, endDate: iso })}
                />
              )}
            </Field>
          </div>
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {isNew ? 'Add year' : 'Save year'}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------- numbering */

const TOKENS: Array<[string, string]> = [
  ['{SEQ}', 'running number'],
  ['{SEQ:4}', 'padded, 0001'],
  ['{YYYY}', 'year, 2026'],
  ['{YY}', 'year, 26'],
  ['{AY}', 'academic year, 2026-27'],
];

const SERIES_TEXT = {
  admission: {
    title: 'Admission numbers',
    hint: 'How new admission numbers look. Leave the number blank when admitting and the next one is used; numbers already taken are skipped.',
    saved: 'Admission numbering saved',
    presets: NUMBERING_PRESETS,
  },
  receipt: {
    title: 'Fee receipt numbers',
    hint: 'One series for the whole school. Receipts never reuse a number, even when cancelled. Include the year ({AY}, {YYYY} or {YY}) if numbers restart every year.',
    saved: 'Receipt numbering saved',
    presets: RECEIPT_NUMBERING_PRESETS,
  },
} as const;

function NumberingSection({ seriesKey }: { seriesKey: NumberSeriesKey }) {
  const text = SERIES_TEXT[seriesKey];
  const q = useNumbering();
  const years = useAcademicYears();
  const canEdit = useCan(CORE_PERMISSIONS.profileManage);
  const invalidate = useInvalidate();
  const series = q.data?.data.find((x) => x.key === seriesKey);
  const current = years.data?.data.find((y) => y.isCurrent);
  const year = current
    ? { label: current.label, startYear: Number(current.startDate.slice(0, 4)) }
    : null;

  const [pattern, setPattern] = useState('');
  const [reset, setReset] = useState<Reset>('never');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!series) return;
    setPattern(series.pattern);
    setReset(series.reset);
    setNext('');
  }, [series]);

  const problems = pattern ? patternProblems(pattern, reset) : ['Enter a pattern'];
  const start = next ? Number(next) : (series?.nextValue ?? 1);
  const examples =
    year && !problems.length ? [0, 1, 2].map((i) => formatNumber(pattern, start + i, year)) : [];
  const dirty = series && (pattern !== series.pattern || reset !== series.reset || next !== '');

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PUT('/api/v1/settings/numbering/{key}', {
          params: { path: { key: seriesKey } },
          body: { pattern, reset, ...(next ? { nextValue: Number(next) } : {}) },
        }),
      ),
    onSuccess: () => {
      setError(null);
      toast.success(text.saved);
      invalidate();
    },
    onError: (err) => setError(err.message),
  });

  return (
    <section aria-labelledby={`num-h-${seriesKey}`} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id={`num-h-${seriesKey}`} className="text-lg font-semibold">
          {text.title}
        </h2>
        <p className="text-sm text-muted">{text.hint}</p>
      </div>
      <Card>
        {q.isLoading || !series ? (
          <Skeleton className="m-5 h-24" />
        ) : (
          <fieldset disabled={!canEdit} className="flex flex-col gap-5 p-5">
            <div className="flex flex-col gap-2">
              <span className="text-[0.929rem] font-medium">Start from a common format</span>
              <div className="flex flex-wrap gap-1.5">
                {text.presets.map((p) => (
                  <Button
                    key={p.pattern}
                    type="button"
                    size="sm"
                    variant={pattern === p.pattern && reset === p.reset ? 'soft' : 'outline'}
                    onClick={() => {
                      setPattern(p.pattern);
                      setReset(p.reset);
                    }}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_200px_160px]">
              <Field
                label="Pattern"
                error={pattern && problems.length ? problems[0] : undefined}
                hint="Your own text plus tokens below. Letters, digits, - and / only."
              >
                {(p) => (
                  <Input
                    {...p}
                    value={pattern}
                    className="font-mono"
                    onChange={(e) => setPattern(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Restart numbering">
                {(p) => (
                  <Select {...p} value={reset} onChange={(e) => setReset(e.target.value as Reset)}>
                    <option value="never">Never</option>
                    <option value="yearly">Every academic year</option>
                  </Select>
                )}
              </Field>
              <Field label="Next number" hint={`Now ${series.nextValue}`}>
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    value={next}
                    placeholder={String(series.nextValue)}
                    onChange={(e) => setNext(e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TOKENS.map(([tok, label]) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => setPattern((v) => v + tok)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-input)] border border-border px-2 text-xs hover:border-border-strong"
                  title={`Add ${tok}`}
                >
                  <code className="font-mono">{tok}</code>
                  <span className="text-muted">{label}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm" aria-live="polite">
                {examples.length ? (
                  <>
                    <span className="text-muted">Next numbers: </span>
                    <span className="font-mono">{examples.join(', ')}</span>
                  </>
                ) : (
                  <span className="text-muted">
                    {year
                      ? 'Fix the pattern to see examples.'
                      : 'Add the current academic year to see examples.'}
                  </span>
                )}
              </p>
              {canEdit ? (
                <Button
                  variant="primary"
                  loading={save.isPending}
                  disabled={!dirty || problems.length > 0}
                  onClick={() => save.mutate()}
                >
                  Save format
                </Button>
              ) : null}
            </div>
            {error ? (
              <p
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
              >
                {error}
              </p>
            ) : null}
          </fieldset>
        )}
      </Card>
    </section>
  );
}
