import { LogOut } from 'lucide-react';
import { Button, Card, Logo } from '@usms/ui';
import { PasswordForm } from './PasswordForm';

/** Shown instead of the app while the user still has a temporary password. */
export function SetPasswordScreen({ name, onSignOut }: { name: string; onSignOut: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5">
            <Logo className="size-7" />
            <span className="text-[1.071rem] font-semibold">EakPustak Gurukul</span>
          </span>
          <Button variant="ghost" size="sm" onClick={onSignOut}>
            <LogOut /> Sign out
          </Button>
        </div>
        <Card className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-xl font-semibold">Welcome, {name.split(' ')[0]}</h1>
            <p className="text-sm text-muted">
              You signed in with a temporary password. Choose your own to continue. Only you will
              know it.
            </p>
          </div>
          <PasswordForm currentLabel="Temporary password" submitLabel="Set password and continue" />
        </Card>
      </div>
    </div>
  );
}
