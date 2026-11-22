import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ChangePasswordSchema } from '@usms/shared';
import { Button, Field, Input, toast } from '@usms/ui';
import { api, ApiError, unwrap } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { bootstrapKey } from '../../lib/bootstrap';

/** Current + new password. Used for the first-sign-in screen and the account menu. */
export function PasswordForm({
  currentLabel = 'Current password',
  submitLabel = 'Change password',
  onDone,
  onCancel,
}: {
  currentLabel?: string;
  submitLabel?: string;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const { updateUser } = useAuth();
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    const parsed = ChangePasswordSchema.safeParse({ currentPassword: current, newPassword: next });
    if (!parsed.success) for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
    if (!fe.newPassword && next !== confirm) fe.confirm = "The two new passwords don't match";
    setErrors(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const user = await unwrap(
        api.POST('/api/v1/me/password', { body: { currentPassword: current, newPassword: next } }),
      );
      updateUser(user);
      await qc.invalidateQueries({ queryKey: bootstrapKey });
      toast.success('Password changed', { description: 'Your other devices were signed out.' });
      onDone?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Password was not changed.';
      setErrors(
        err instanceof ApiError && err.status === 400 ? { currentPassword: msg } : { form: msg },
      );
    } finally {
      setBusy(false);
    }
  };

  const type = show ? 'text' : 'password';
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
      <Field label={currentLabel} error={errors.currentPassword}>
        {(p) => (
          <Input
            {...p}
            type={type}
            autoComplete="current-password"
            autoFocus
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        )}
      </Field>
      <Field
        label="New password"
        hint="At least 10 characters. A short sentence works well."
        error={errors.newPassword}
      >
        {(p) => (
          <Input
            {...p}
            type={type}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        )}
      </Field>
      <Field label="New password again" error={errors.confirm}>
        {(p) => (
          <Input
            {...p}
            type={type}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        )}
      </Field>
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="flex w-fit items-center gap-2 text-sm text-muted hover:text-text"
        aria-pressed={show}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}{' '}
        {show ? 'Hide passwords' : 'Show passwords'}
      </button>
      {errors.form ? (
        <p
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
        >
          {errors.form}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
