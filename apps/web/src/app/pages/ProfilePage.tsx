import { Link } from '@tanstack/react-router';
import {
  ChevronRight,
  FileLock2,
  FileText,
  KeyRound,
  LogOut,
  ShieldCheck,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Avatar, Button, Card, Dialog, DialogContent, ThemePicker } from '@usms/ui';
import { clientModules } from '../../modules/_registry.gen';
import { iconFor } from '../../lib/icons';
import { useAuth } from '../../lib/auth';
import { useBootstrap } from '../../lib/bootstrap';
import { t } from '../../lib/i18n';
import { choicesOf, LanguagePicker } from '../shell/LanguagePicker';
import { isPortal, moduleNav } from '../shell/nav';
import { PasswordForm } from '../shell/PasswordForm';
import { roleLabel } from '../shell/roles';
import { TwoStepPanel } from '../shell/TwoStepSetup';

const ROW =
  'flex min-h-14 w-full items-center gap-3 px-5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:shadow-focus';

/** The signed-in person's own page: who they are, how the app looks, and how they sign in. */
export function ProfilePage() {
  const { user, signOut } = useAuth();
  const { data: boot } = useBootstrap();
  const [open, setOpen] = useState<'password' | 'twoStep' | null>(null);
  // Pages about this person (My payslips, My service book): here, not in the menu (#77).
  const own = useMemo(() => moduleNav(clientModules, boot).filter((n) => n.own), [boot]);
  const me = boot?.user ?? user;
  if (!me) return null;
  const close = () => setOpen(null);
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
      <header className="flex items-center gap-4">
        <Avatar name={me.name} className="size-16 text-lg" />
        <div className="min-w-0">
          <h1 className="text-[2rem] font-semibold leading-tight [overflow-wrap:anywhere]">
            {me.name}
          </h1>
          <p className="text-sm text-muted">{me.roles.map((r) => t(roleLabel(r))).join(', ')}</p>
          {me.email ? (
            <p className="text-sm text-muted [overflow-wrap:anywhere]">{me.email}</p>
          ) : null}
          <p className="text-sm text-muted">{boot?.settings.school.name}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => void signOut()}
          className="ml-auto shrink-0 self-start"
        >
          <LogOut aria-hidden /> {t('Sign out')}
        </Button>
      </header>

      {own.length ? (
        <Section title={t('Your pages')}>
          <div className="flex flex-col divide-y divide-border">
            {own.map((n) => (
              <Link key={n.to} to={n.to} className={ROW}>
                <Row icon={iconFor(n.icon)}>{t(n.label)}</Row>
              </Link>
            ))}
          </div>
        </Section>
      ) : null}

      <Section title={t('Theme')}>
        <div className="p-5">
          <ThemePicker label={t('Theme')} text={t} />
        </div>
      </Section>

      {boot && choicesOf(boot).length ? (
        <Section title={t('Language')}>
          <div className="p-5">
            <LanguagePicker />
          </div>
        </Section>
      ) : null}

      <Section title={t('Account')}>
        <div className="flex flex-col divide-y divide-border">
          <button type="button" onClick={() => setOpen('password')} className={ROW}>
            <Row icon={KeyRound}>{t('Change password')}</Row>
          </button>
          {isPortal(me.roles) ? (
            <Link to="/delete-account" className={ROW}>
              <Row icon={UserX}>{t('Delete account')}</Row>
            </Link>
          ) : (
            <button type="button" onClick={() => setOpen('twoStep')} className={ROW}>
              <Row icon={ShieldCheck}>Two-step sign-in</Row>
            </button>
          )}
          <Link to="/privacy-policy" className={ROW}>
            <Row icon={FileLock2}>{t('Privacy policy')}</Row>
          </Link>
          <Link to="/terms" className={ROW}>
            <Row icon={FileText}>{t('Terms of service')}</Row>
          </Link>
        </div>
      </Section>

      <Dialog open={open === 'twoStep'} onOpenChange={close}>
        <DialogContent
          title="Two-step sign-in"
          description="A code from your phone as well as your password, so a stolen password isn’t enough."
        >
          <TwoStepPanel onClose={close} />
        </DialogContent>
      </Dialog>
      <Dialog open={open === 'password'} onOpenChange={close}>
        <DialogContent
          title={t('Change password')}
          description="Your other devices will be signed out."
        >
          <PasswordForm onDone={close} onCancel={close} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 font-sans text-sm font-medium tracking-normal text-muted">{title}</h2>
      <Card className="overflow-hidden p-0">{children}</Card>
    </section>
  );
}

function Row({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <>
      <Icon className="size-4 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">{children}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </>
  );
}
