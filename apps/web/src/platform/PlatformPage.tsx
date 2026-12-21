import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { useSearch } from '@tanstack/react-router';
import {
  Building2,
  Check,
  Copy,
  IndianRupee,
  KeyRound,
  LogOut,
  Pencil,
  Plug,
  Plus,
  ShieldCheck,
  MoreHorizontal,
  Pause,
  Play,
  Trash2,
  Languages,
  Palette,
} from 'lucide-react';
import {
  PARENT_LANGUAGES,
  PARENT_LANGUAGE_LABEL,
  formatPaise,
  type ParentLanguage,
  type PlatformSchool,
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
  Logo,
  Menu,
  MenuItem,
  MenuSeparator,
  RequestIdChip,
  Skeleton,
  ThemeSwitch,
  useTheme,
  cn,
  toast,
  TableScroll,
  PageHeader,
  useKept,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { PageTabs } from '../lib/PageTabs';
import { AppVersionCard } from './AppVersionCard';
import { BillingCatalogue, SchoolPlanDialog } from './BillingPanel';
import { SchoolColoursDialog } from './SchoolColoursDialog';
import { ServicesPanel } from './ServicesPanel';
import { MessagingPanel } from './MessagingPanel';
import {
  useActivity,
  useChangePassword,
  useCreateSchool,
  useDeleteSchool,
  useRestoreSchool,
  useOperator,
  useResetSchoolAdmin,
  useSchoolAdmins,
  useSchools,
  useSignIn,
  useSignOut,
  useTotp,
  useUpdateSchool,
} from './api';

/**
 * Platform console (ADR-025): EakPustak operators add, rename, suspend and reactivate schools
 * and see how much each one uses the app. Never a school's students, staff, marks or money.
 */
export function PlatformPage() {
  const me = useOperator();
  useEffect(() => {
    document.title = 'Platform console · EakPustak';
  }, []);
  if (me.isPending)
    return (
      <Frame>
        <Skeleton className="mx-auto mt-24 h-72 w-full max-w-sm" />
      </Frame>
    );
  if (me.isError)
    return (
      <Frame>
        <ErrorState detail={problem(me.error).message} onRetry={() => void me.refetch()} />
      </Frame>
    );
  if (!me.data) return <SignIn />;
  if (me.data.mustChangePassword) return <FirstPassword name={me.data.name} />;
  return <Console />;
}

type Failure = { message: string; requestId?: string };
const problem = (err: unknown): Failure =>
  err instanceof ApiError
    ? {
        message:
          err.status === 429 ? 'Too many attempts. Wait a minute, then try again.' : err.message,
        requestId: err.requestId,
      }
    : { message: "Can't reach the server. Check your connection and try again." };
/** A field's message from a 400 with `errors: [{ path, message }]`. */
const fieldError = (err: unknown, path: string) =>
  err instanceof ApiError
    ? (err.problem.errors as Array<{ path: string; message: string }> | undefined)?.find(
        (e) => e.path === path,
      )?.message
    : undefined;

function ErrorBox({ error }: { error: Failure | null }) {
  return error ? (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      <p>{error.message}</p>
      {error.requestId ? <RequestIdChip id={error.requestId} /> : null}
    </div>
  ) : null;
}

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className="size-9" />
      <span className="font-semibold tracking-[-0.01em]">EakPustak</span>
      <Badge tone="warning">Platform</Badge>
    </span>
  );
}

function Frame({ children, top }: { children: ReactNode; top?: ReactNode }) {
  // The console is always in EakPustak's colours, whatever school this browser last opened.
  const { setColours, setLight } = useTheme();
  useEffect(() => {
    setColours(null);
    setLight('soft');
  }, [setColours, setLight]);
  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 border-b border-border bg-bg/85 backdrop-blur print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Brand />
          <div className="flex items-center gap-2">
            {top}
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

/* ── Sign in ──────────────────────────────────────────────────────────────────────────── */

function SignIn() {
  const signIn = useSignIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);

  const run = async (e: FormEvent, step: () => Promise<unknown>) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame>
      <Card className="mx-auto flex w-full flex-col gap-5 border-0 bg-transparent p-0 shadow-none sm:mt-16 sm:max-w-sm sm:border sm:bg-surface-1 sm:p-6 sm:shadow-card">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">Platform console</h1>
          <p className="text-sm text-muted">
            For EakPustak staff. Schools sign in at their own address.
          </p>
        </div>
        {challenge ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              void run(e, async () => {
                await signIn.code(challenge, code);
              })
            }
          >
            <Field
              label="Code from your authenticator app"
              hint="6 digits, changes every 30 seconds"
            >
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              )}
            </Field>
            <ErrorBox error={error} />
            <Button type="submit" variant="primary" loading={busy} disabled={code.length !== 6}>
              Verify
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setChallenge(null);
                setCode('');
                setError(null);
              }}
            >
              Back
            </Button>
          </form>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              void run(e, async () => {
                const r = await signIn.password(email, password);
                if (r.status === 'totp') setChallenge(r.challenge);
              })
            }
          >
            <Field label="Email">
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
            <Field label="Password">
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
            <ErrorBox error={error} />
            <Button type="submit" variant="primary" loading={busy} disabled={!email || !password}>
              Sign in
            </Button>
          </form>
        )}
      </Card>
    </Frame>
  );
}

function PasswordForm({ submitLabel, onDone }: { submitLabel: string; onDone?: () => void }) {
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const mismatch = again.length > 0 && again !== next;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        change.mutate(
          { current, next },
          {
            onSuccess: () => {
              setCurrent('');
              setNext('');
              setAgain('');
              onDone?.();
            },
          },
        );
      }}
    >
      <Field label="Current password" error={fieldError(change.error, 'current')}>
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        )}
      </Field>
      <Field
        label="New password"
        hint="At least 12 characters, letters and numbers"
        error={fieldError(change.error, 'next')}
      >
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        )}
      </Field>
      <Field label="New password again" error={mismatch ? 'Doesn’t match' : undefined}>
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        )}
      </Field>
      {change.error && !fieldError(change.error, 'current') && !fieldError(change.error, 'next') ? (
        <ErrorBox error={problem(change.error)} />
      ) : null}
      <Button
        type="submit"
        variant="primary"
        loading={change.isPending}
        disabled={!current || next.length < 12 || next !== again}
      >
        {submitLabel}
      </Button>
    </form>
  );
}

function FirstPassword({ name }: { name: string }) {
  const out = useSignOut();
  return (
    <Frame
      top={
        <Button variant="ghost" size="sm" onClick={() => out.mutate()}>
          Sign out
        </Button>
      }
    >
      <Card className="mx-auto mt-16 flex w-full max-w-sm flex-col gap-5 p-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-[-0.02em]">Welcome, {name}</h1>
          <p className="text-sm text-muted">
            Replace the temporary password with one only you know.
          </p>
        </div>
        <PasswordForm submitLabel="Save and continue" />
      </Card>
    </Frame>
  );
}

/* ── Console ──────────────────────────────────────────────────────────────────────────── */

const TABS = [
  { key: 'schools', label: 'Schools' },
  { key: 'services', label: 'Services' },
  { key: 'billing', label: 'Billing' },
  { key: 'security', label: 'My security' },
  { key: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['key'];

function Console() {
  const me = useOperator().data!;
  const out = useSignOut();
  // In the address, so a reload or the back button keeps the section.
  const asked = (useSearch({ strict: false }) as { tab?: string }).tab;
  const tab: Tab = TABS.find((t) => t.key === asked)?.key ?? 'schools';
  return (
    <Frame
      top={
        <>
          <span className="hidden text-sm text-muted sm:inline">{me.name}</span>
          <Button variant="ghost" size="sm" onClick={() => out.mutate()}>
            <LogOut aria-hidden /> Sign out
          </Button>
        </>
      }
    >
      <div className="mb-6">
        <PageTabs
          label="Console"
          tabs={TABS.map(({ key, label }) => ({
            to: '/platform',
            label,
            search: { tab: key },
            open: key === tab,
          }))}
        />
      </div>
      {tab === 'schools' ? (
        <Schools />
      ) : tab === 'services' ? (
        <section className="flex flex-col gap-4">
          <PageHeader title="Services">
            The platform default every school uses. A school can have its own from its row on
            Schools → Services.
          </PageHeader>
          <ServicesPanel />
          <AppVersionCard />
        </section>
      ) : tab === 'billing' ? (
        <BillingCatalogue />
      ) : tab === 'security' ? (
        <Security />
      ) : (
        <ActivityList />
      )}
    </Frame>
  );
}

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

function Schools() {
  const q = useSchools();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<PlatformSchool | null>(null);
  const [pausing, setPausing] = useState<PlatformSchool | null>(null);
  const [servicesOf, setServicesOf] = useState<PlatformSchool | null>(null);
  const keptServicesOf = useKept(servicesOf);
  const keptPausing = useKept(pausing);
  const [deleting, setDeleting] = useState<PlatformSchool | null>(null);
  const [resetting, setResetting] = useState<PlatformSchool | null>(null);
  const [languagesOf, setLanguagesOf] = useState<PlatformSchool | null>(null);
  const [coloursFor, setColoursFor] = useState<PlatformSchool | null>(null);
  const [planOf, setPlanOf] = useState<PlatformSchool | null>(null);
  const restore = useRestoreSchool();
  const update = useUpdateSchool();
  const address = (slug: string) =>
    q.data?.baseDomain ? `${slug}.${q.data.baseDomain}` : `X-School: ${slug}`;

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Schools"
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Add school
          </Button>
        }
      >
        Counts only. What's inside a school stays with the school.
      </PageHeader>

      {q.isPending ? (
        <Skeleton className="h-64" />
      ) : q.isError ? (
        <ErrorState detail={problem(q.error).message} onRetry={() => void q.refetch()} />
      ) : q.data.data.length === 0 ? (
        <Card>
          <EmptyState icon={<Building2 />} title="No schools yet">
            Add the first school and hand its Super Admin the temporary password.
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="table-cards w-full min-w-[760px] text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">School</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Setup</th>
                  <th className="px-3 py-2.5 text-right font-medium">Students</th>
                  <th className="px-3 py-2.5 text-right font-medium">Staff</th>
                  <th className="px-3 py-2.5 text-right font-medium">Logins</th>
                  <th className="px-3 py-2.5 text-right font-medium">Modules on</th>
                  <th className="px-3 py-2.5 font-medium">Plan</th>
                  <th className="px-3 py-2.5 font-medium">Last sign-in</th>
                  <th className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium">{s.name}</p>
                      <p className="font-mono text-xs text-muted">{address(s.slug)}</p>
                    </td>
                    <td data-label="Status" className="px-3 py-3">
                      {s.deleteAfter ? (
                        <Badge tone="danger">Deleting {date.format(new Date(s.deleteAfter))}</Badge>
                      ) : (
                        <Badge tone={s.status === 'active' ? 'success' : 'danger'}>
                          {s.status === 'active' ? 'Active' : 'Suspended'}
                        </Badge>
                      )}
                    </td>
                    <td data-label="Setup" className="px-3 py-3">
                      <SetupProgress done={s.setup.done} total={s.setup.total} />
                    </td>
                    <td data-label="Students" className="px-3 py-3 text-right tabular-nums">
                      {s.students}
                    </td>
                    <td data-label="Staff" className="px-3 py-3 text-right tabular-nums">
                      {s.staff}
                    </td>
                    <td data-label="Logins" className="px-3 py-3 text-right tabular-nums">
                      {s.logins}
                    </td>
                    <td data-label="Modules on" className="px-3 py-3 text-right tabular-nums">
                      {s.modulesOn}
                    </td>
                    <td data-label="Plan" className="px-3 py-3">
                      {s.plan ? (
                        <>
                          <p>{s.plan.packageName}</p>
                          <p className="text-xs text-muted tabular-nums">
                            {formatPaise(s.plan.perStudentPaise)} / student
                          </p>
                        </>
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                    </td>
                    <td data-label="Last sign-in" className="px-3 py-3 text-muted">
                      {s.lastSignInAt ? dateTime.format(new Date(s.lastSignInAt)) : 'Never'}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {s.deleteAfter ? (
                          <Button
                            variant="outline"
                            size="sm"
                            loading={restore.isPending && restore.variables === s.id}
                            onClick={() =>
                              restore.mutate(s.id, {
                                onSuccess: () => toast.success(`${s.name} is restored`),
                                onError: (e) => toast.error(problem(e).message),
                              })
                            }
                          >
                            Restore
                          </Button>
                        ) : null}
                        <Menu
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Manage ${s.name}`}
                              loading={update.isPending && update.variables?.id === s.id}
                            >
                              <MoreHorizontal aria-hidden />
                            </Button>
                          }
                        >
                          <MenuItem icon={<Pencil />} onSelect={() => setRenaming(s)}>
                            Rename
                          </MenuItem>
                          <MenuItem icon={<Plug />} onSelect={() => setServicesOf(s)}>
                            Services
                          </MenuItem>
                          <MenuItem icon={<Languages />} onSelect={() => setLanguagesOf(s)}>
                            Parent app languages
                          </MenuItem>
                          <MenuItem icon={<Palette />} onSelect={() => setColoursFor(s)}>
                            Colours and light mode
                          </MenuItem>
                          <MenuItem icon={<IndianRupee />} onSelect={() => setPlanOf(s)}>
                            Billing plan
                          </MenuItem>
                          {s.deleteAfter ? null : (
                            <>
                              <MenuItem icon={<KeyRound />} onSelect={() => setResetting(s)}>
                                New Super Admin password
                              </MenuItem>
                              <MenuSeparator />
                              {s.status === 'active' ? (
                                <MenuItem icon={<Pause />} onSelect={() => setPausing(s)}>
                                  Suspend
                                </MenuItem>
                              ) : (
                                <MenuItem
                                  icon={<Play />}
                                  onSelect={() =>
                                    update.mutate(
                                      { id: s.id, status: 'active' },
                                      {
                                        onSuccess: () => toast.success(`${s.name} is active again`),
                                        onError: (e) => toast.error(problem(e).message),
                                      },
                                    )
                                  }
                                >
                                  Reactivate
                                </MenuItem>
                              )}
                              <MenuItem
                                icon={<Trash2 />}
                                tone="danger"
                                onSelect={() => setDeleting(s)}
                              >
                                Delete school
                              </MenuItem>
                            </>
                          )}
                        </Menu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}

      <AddSchool open={adding} onOpenChange={setAdding} address={address} />
      <RenameSchool school={renaming} onClose={() => setRenaming(null)} />
      {coloursFor ? (
        <SchoolColoursDialog school={coloursFor} onClose={() => setColoursFor(null)} />
      ) : null}
      {languagesOf ? (
        <SchoolLanguages school={languagesOf} onClose={() => setLanguagesOf(null)} />
      ) : null}
      <Dialog open={!!servicesOf} onOpenChange={(o) => !o && setServicesOf(null)}>
        {keptServicesOf ? (
          <DialogContent
            title={`Services for ${keptServicesOf.name}`}
            description="The school's own setup replaces the platform default for this school only."
            className="max-w-2xl"
          >
            <div className="flex flex-col gap-4">
              <ServicesPanel schoolId={keptServicesOf.id} />
              <MessagingPanel schoolId={keptServicesOf.id} />
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
      <DeleteSchool school={deleting} onClose={() => setDeleting(null)} />
      <ResetAdmin school={resetting} address={address} onClose={() => setResetting(null)} />
      <SchoolPlanDialog school={planOf} onClose={() => setPlanOf(null)} />
      <Dialog open={!!pausing} onOpenChange={(o) => !o && setPausing(null)}>
        {keptPausing ? (
          <DialogContent
            title={`Suspend ${keptPausing.name}?`}
            description="Everyone at the school is signed out within a minute and can't sign in until you reactivate it. Nothing is deleted."
            footer={
              <>
                <Button variant="ghost" onClick={() => setPausing(null)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  loading={update.isPending}
                  onClick={() =>
                    update.mutate(
                      { id: keptPausing.id, status: 'suspended' },
                      {
                        onSuccess: () => {
                          toast.success(`${keptPausing.name} is suspended`);
                          setPausing(null);
                        },
                        onError: (e) => toast.error(problem(e).message),
                      },
                    )
                  }
                >
                  Suspend
                </Button>
              </>
            }
          />
        ) : null}
      </Dialog>
    </section>
  );
}

const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

function AddSchool({
  open,
  onOpenChange,
  address,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  address: (slug: string) => string;
}) {
  const create = useCreateSchool();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [copied, setCopied] = useState(false);
  const reset = () => {
    create.reset();
    setName('');
    setSlug('');
    setSlugTouched(false);
    setAdminName('');
    setAdminEmail('');
    setCopied(false);
  };
  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) reset();
  };
  const done = create.data;

  return (
    <Dialog open={open} onOpenChange={close}>
      {done ? (
        <DialogContent
          title={`${done.school.name} is ready`}
          description="Give the Super Admin these details. The password is shown only now; they choose their own at first sign-in."
          footer={
            <Button variant="primary" onClick={() => close(false)}>
              Done
            </Button>
          }
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-[var(--radius-input)] border border-border bg-surface-2 p-4 text-sm">
            <dt className="text-muted">Address</dt>
            <dd className="font-mono">{address(done.school.slug)}</dd>
            <dt className="text-muted">Email</dt>
            <dd className="font-mono">{done.admin.email}</dd>
            <dt className="text-muted">Password</dt>
            <dd className="flex items-center gap-2 font-mono">
              {done.admin.temporaryPassword}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Copy password"
                onClick={() => {
                  void navigator.clipboard.writeText(done.admin.temporaryPassword).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              </Button>
            </dd>
          </dl>
        </DialogContent>
      ) : (
        <DialogContent
          title="Add a school"
          description="Creates the school with every module's defaults, its roles and a first Super Admin login."
          footer={
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="add-school"
                loading={create.isPending}
                disabled={!name.trim() || !slug || !adminName.trim() || !adminEmail.trim()}
              >
                Add school
              </Button>
            </>
          }
        >
          <form
            id="add-school"
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate({ name, slug, adminName, adminEmail });
            }}
          >
            <Field label="School name" error={fieldError(create.error, 'name')}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slugTouched) setSlug(slugify(e.target.value));
                  }}
                />
              )}
            </Field>
            <Field
              label="Address"
              hint={slug ? address(slug) : 'Lower-case letters, digits and hyphens'}
              error={fieldError(create.error, 'slug')}
            >
              {(p) => (
                <Input
                  {...p}
                  value={slug}
                  className="font-mono"
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                />
              )}
            </Field>
            <Field label="Super Admin's name" error={fieldError(create.error, 'adminName')}>
              {(p) => (
                <Input {...p} value={adminName} onChange={(e) => setAdminName(e.target.value)} />
              )}
            </Field>
            <Field label="Super Admin's email" error={fieldError(create.error, 'adminEmail')}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                />
              )}
            </Field>
            {create.error &&
            !['name', 'slug', 'adminName', 'adminEmail'].some((p) =>
              fieldError(create.error, p),
            ) ? (
              <ErrorBox error={problem(create.error)} />
            ) : null}
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Which languages parents of this school can choose. English is always there. */
function SchoolLanguages({ school, onClose }: { school: PlatformSchool; onClose: () => void }) {
  const update = useUpdateSchool();
  const [on, setOn] = useState<ParentLanguage[]>(school.parentLanguages);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Parent app languages"
        description={`What parents at ${school.name} can choose. Staff screens stay in English.`}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={update.isPending}
              onClick={() =>
                update.mutate(
                  { id: school.id, parentLanguages: on },
                  {
                    onSuccess: () => {
                      toast.success('Languages saved');
                      onClose();
                    },
                  },
                )
              }
            >
              Save
            </Button>
          </>
        }
      >
        <fieldset className="flex flex-col gap-3 text-sm">
          <legend className="sr-only">Languages</legend>
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" checked disabled className="size-4" /> English (always on)
          </label>
          {PARENT_LANGUAGES.map((l) => (
            <label key={l} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--brand)]"
                checked={on.includes(l)}
                onChange={(e) =>
                  setOn((x) => (e.target.checked ? [...x, l] : x.filter((y) => y !== l)))
                }
              />
              {PARENT_LANGUAGE_LABEL[l]}
            </label>
          ))}
          <p className="text-muted">
            The translations are a draft. Have a native speaker check them before you switch one on
            for a real school.
          </p>
          {update.error ? (
            <p role="alert" className="text-danger">
              {problem(update.error).message}
            </p>
          ) : null}
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}

function RenameSchool({ school, onClose }: { school: PlatformSchool | null; onClose: () => void }) {
  const keptSchool = useKept(school);
  const update = useUpdateSchool();
  const [name, setName] = useState('');
  useEffect(() => {
    if (school) {
      setName(school.name);
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school]);
  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      {keptSchool ? (
        <DialogContent
          title="Rename school"
          description="The address stays the same. The school's own profile name is set by the school."
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="rename-school"
                loading={update.isPending}
                disabled={name.trim().length < 3 || name.trim() === keptSchool.name}
              >
                Save
              </Button>
            </>
          }
        >
          <form
            id="rename-school"
            onSubmit={(e) => {
              e.preventDefault();
              update.mutate(
                { id: keptSchool.id, name: name.trim() },
                {
                  onSuccess: () => {
                    toast.success('School renamed');
                    onClose();
                  },
                },
              );
            }}
          >
            <Field
              label="Name"
              error={
                fieldError(update.error, 'name') ??
                (update.error ? problem(update.error).message : undefined)
              }
            >
              {(p) => (
                <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
              )}
            </Field>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/* ── Security ─────────────────────────────────────────────────────────────────────────── */

function Security() {
  const me = useOperator().data!;
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title="My security">Your own password and authenticator app.</PageHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted" aria-hidden />
            <h2 className="font-semibold">Password</h2>
          </div>
          <p className="text-sm text-muted">Changing it signs you out everywhere else.</p>
          <PasswordForm
            submitLabel="Change password"
            onDone={() => toast.success('Password changed')}
          />
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-muted" aria-hidden />
              <h2 className="font-semibold">Authenticator app</h2>
            </div>
            <Badge tone={me.totpEnabled ? 'success' : 'neutral'}>
              {me.totpEnabled ? 'On' : 'Off'}
            </Badge>
          </div>
          {me.totpEnabled ? <TotpOff /> : <TotpOn />}
        </Card>
      </div>
    </section>
  );
}

function TotpOn() {
  const { setup, enable } = useTotp();
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  useEffect(() => {
    if (!setup.data) return;
    void QRCode.toDataURL(setup.data.uri, { margin: 1, width: 200 }).then(setQr);
  }, [setup.data]);

  if (!setup.data)
    return (
      <>
        <p className="text-sm text-muted">
          Ask for a 6-digit code from an app such as Google Authenticator or Microsoft Authenticator
          at every sign-in, so a password alone isn't enough.
        </p>
        {setup.error ? <ErrorBox error={problem(setup.error)} /> : null}
        <Button variant="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
          Set up
        </Button>
      </>
    );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        enable.mutate(code, { onSuccess: () => toast.success('Authenticator is on') });
      }}
    >
      <p className="text-sm text-muted">
        Scan this in the app, or type the key. Then enter the code it shows.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {qr ? (
          <img
            src={qr}
            alt="QR code for the authenticator app"
            className="size-40 rounded-md bg-white p-1"
          />
        ) : (
          <Skeleton className="size-40" />
        )}
        <code className="break-all rounded-md bg-surface-2 px-2 py-1 font-mono text-xs">
          {setup.data.secret.replace(/(.{4})/g, '$1 ').trim()}
        </code>
      </div>
      <Field label="Code from the app" error={fieldError(enable.error, 'code')}>
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="primary"
        loading={enable.isPending}
        disabled={code.length !== 6}
      >
        Turn on
      </Button>
    </form>
  );
}

function TotpOff() {
  const { disable } = useTotp();
  const [password, setPassword] = useState('');
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        disable.mutate(password, { onSuccess: () => toast.success('Authenticator is off') });
      }}
    >
      <p className="text-sm text-muted">
        Sign-in asks for a code from your app. To stop that (for a new phone, say), enter your
        password.
      </p>
      <Field label="Password" error={fieldError(disable.error, 'password')}>
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" variant="outline" loading={disable.isPending} disabled={!password}>
        Turn off
      </Button>
    </form>
  );
}

/* ── Activity ─────────────────────────────────────────────────────────────────────────── */

const ACTION: Record<string, string> = {
  'platform.signin': 'Signed in',
  'platform.signin.failed': 'Wrong password or code',
  'platform.signout': 'Signed out',
  'platform.password.change': 'Changed password',
  'platform.totp.setup': 'Started authenticator setup',
  'platform.totp.enable': 'Turned the authenticator on',
  'platform.totp.disable': 'Turned the authenticator off',
  'platform.school.create': 'Added a school',
  'platform.school.rename': 'Renamed a school',
  'platform.school.suspend': 'Suspended a school',
  'platform.school.colours': 'Changed a school’s colours',
  'platform.school.light': 'Changed a school’s light background',
  'platform.school.languages': 'Changed a school’s parent app languages',
  'platform.school.reactivate': 'Reactivated a school',
  'platform.app-version': 'Changed the Android app versions',
  'platform.billing.product.create': 'Added a package or add-on',
  'platform.billing.product.update': 'Changed a package or add-on',
  'platform.billing.plan.save': 'Saved a billing plan',
  'platform.billing.plan.remove': 'Removed a billing plan',
  'platform.billing.settings.save': 'Saved invoice details',
  'platform.billing.invoice.raise': 'Invoice raised (count date)',
  'platform.billing.invoice.extend': 'Changed the last day to pay an invoice',
  'platform.billing.payment.record': 'Recorded a payment',
  'platform.billing.payment.clear': 'Marked a cheque cleared',
  'platform.billing.payment.void': 'Voided a payment',
  'platform.school.admin_reset': 'Gave a Super Admin a new password',
  'platform.school.delete': 'Started deleting a school',
  'platform.school.restore': 'Restored a school',
  'platform.operator.create': 'Operator added (command line)',
  'platform.operator.reset': 'Operator password reset (command line)',
};

function ActivityList() {
  const q = useActivity();
  return (
    <section className="flex flex-col gap-4">
      <PageHeader title="Activity">The last 100 things operators did.</PageHeader>
      {q.isPending ? (
        <Skeleton className="h-64" />
      ) : q.isError ? (
        <ErrorState detail={problem(q.error).message} onRetry={() => void q.refetch()} />
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {q.data.data.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm"
              >
                <span>
                  <span className="font-medium">{e.operator ?? 'System'}</span>{' '}
                  <span className="text-muted">·</span> {ACTION[e.action] ?? e.action}
                  {e.school ? <span className="text-muted"> · {e.school}</span> : null}
                </span>
                <time className="text-xs text-muted" dateTime={e.at}>
                  {dateTime.format(new Date(e.at))}
                  {e.ip ? ` · ${e.ip}` : ''}
                </time>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

/** "5/8" with a thin bar: how far the school's own setup guide has got. */
function SetupProgress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2" title={`${done} of ${total} setup steps done`}>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn('h-full', done === total ? 'bg-success' : 'bg-brand')}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-muted">
        {done}/{total}
      </span>
    </div>
  );
}

/** Type the address + password (and code) to delete; the school closes now, erased in 30 days. */
function DeleteSchool({ school, onClose }: { school: PlatformSchool | null; onClose: () => void }) {
  const keptSchool = useKept(school);
  const me = useOperator().data;
  const del = useDeleteSchool();
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    setConfirm('');
    setPassword('');
    setCode('');
    del.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school]);
  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      {keptSchool ? (
        <DialogContent
          title={`Delete ${keptSchool.name}?`}
          description="Everyone at the school is signed out and nobody can sign in. You can restore it for 30 days; after that every student, staff member, mark, fee record and file of the school is erased for good."
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                type="submit"
                form="delete-school"
                loading={del.isPending}
                disabled={confirm.trim() !== keptSchool.slug || !password}
              >
                Delete school
              </Button>
            </>
          }
        >
          <form
            id="delete-school"
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              del.mutate(
                { id: keptSchool.id, confirm, password, ...(code ? { code } : {}) },
                {
                  onSuccess: (r) => {
                    toast.success(
                      `${keptSchool.name} is closed and will be erased on ${date.format(new Date(r.deleteAfter!))}`,
                    );
                    onClose();
                  },
                },
              );
            }}
          >
            <Field
              label={`Type ${keptSchool.slug} to confirm`}
              error={fieldError(del.error, 'confirm')}
            >
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  className="font-mono"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              )}
            </Field>
            <Field label="Your password" error={fieldError(del.error, 'password')}>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
            {me?.totpEnabled ? (
              <Field label="Code from your authenticator app" error={fieldError(del.error, 'code')}>
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
            ) : null}
            {del.error && !['confirm', 'password', 'code'].some((k) => fieldError(del.error, k)) ? (
              <ErrorBox error={problem(del.error)} />
            ) : null}
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/**
 * A new temporary password for one of a school's Super Admins (ADR-025 (8)): the operator
 * re-enters their password; the new one is shown once and changed at the next sign-in.
 */
function ResetAdmin({
  school,
  address,
  onClose,
}: {
  school: PlatformSchool | null;
  address: (slug: string) => string;
  onClose: () => void;
}) {
  const keptSchool = useKept(school);
  const me = useOperator().data;
  const admins = useSchoolAdmins(school?.id);
  const reset = useResetSchoolAdmin();
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [twoStep, setTwoStep] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setUserId('');
    setPassword('');
    setCode('');
    setTwoStep(false);
    reset.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school]);
  const list = admins.data?.data ?? [];
  const chosen = userId || (list.length === 1 ? list[0]!.id : '');
  const done = reset.data;
  return (
    <Dialog open={!!school} onOpenChange={(o) => !o && onClose()}>
      {keptSchool && done ? (
        <DialogContent
          title="New password ready"
          description="Give the Super Admin these details. The password is shown only now; they choose their own at their next sign-in. They were signed out everywhere."
          footer={
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          }
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-[var(--radius-input)] border border-border bg-surface-2 p-4 text-sm">
            <dt className="text-muted">Address</dt>
            <dd className="font-mono">{address(keptSchool.slug)}</dd>
            <dt className="text-muted">Email</dt>
            <dd className="font-mono">{done.email ?? '—'}</dd>
            <dt className="text-muted">Password</dt>
            <dd className="flex items-center gap-2 font-mono">
              {done.temporaryPassword}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Copy password"
                onClick={() => {
                  void navigator.clipboard.writeText(done.temporaryPassword).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              </Button>
            </dd>
          </dl>
        </DialogContent>
      ) : keptSchool ? (
        <DialogContent
          title={`New password for ${keptSchool.name}`}
          description="For a Super Admin who forgot their password or never got the first one. Their old password stops working, they are signed out everywhere, and the school's audit log shows that EakPustak did it."
          footer={
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="reset-admin"
                loading={reset.isPending}
                disabled={!chosen || !password}
              >
                Give a new password
              </Button>
            </>
          }
        >
          <form
            id="reset-admin"
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              reset.mutate({
                id: keptSchool.id,
                userId: chosen,
                password,
                ...(code ? { code } : {}),
                ...(twoStep ? { twoStep } : {}),
              });
            }}
          >
            {admins.isLoading ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : admins.error ? (
              <ErrorBox error={problem(admins.error)} />
            ) : !list.length ? (
              <p className="text-sm text-muted">This school has no Super Admin account.</p>
            ) : (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm font-medium">Super Admin</legend>
                {list.map((a) => (
                  <label
                    key={a.id}
                    className="flex items-center gap-3 rounded-[var(--radius-input)] border border-border p-3 text-sm"
                  >
                    <input
                      type="radio"
                      name="admin"
                      className="accent-[var(--color-brand)]"
                      checked={chosen === a.id}
                      onChange={() => setUserId(a.id)}
                    />
                    <span className="flex flex-col">
                      <span className="font-medium">{a.name}</span>
                      <span className="text-muted">
                        {a.email ?? 'No email'}
                        {a.status !== 'active' ? ' · sign-in turned off' : ''}
                        {a.mustChangePassword ? ' · hasn’t set their own password yet' : ''}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--brand)]"
                checked={twoStep}
                onChange={(e) => setTwoStep(e.target.checked)}
              />
              <span>
                They lost their phone
                <span className="block text-muted">
                  Also takes off their authenticator app. They set it up again at their next
                  sign-in.
                </span>
              </span>
            </label>
            <Field label="Your password" error={fieldError(reset.error, 'password')}>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
            {me?.totpEnabled ? (
              <Field
                label="Code from your authenticator app"
                error={fieldError(reset.error, 'code')}
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                )}
              </Field>
            ) : null}
            {reset.error && !['password', 'code'].some((k) => fieldError(reset.error, k)) ? (
              <ErrorBox error={problem(reset.error)} />
            ) : null}
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
