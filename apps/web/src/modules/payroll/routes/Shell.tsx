import type { FormEvent, ReactNode } from 'react';
import { Button, Dialog, DialogContent } from '@usms/ui';

/** A small form dialog with Cancel and a submit button. */
export function Shell({
  title,
  description,
  onClose,
  onSubmit,
  busy,
  submit,
  error,
  children,
  wide,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  submit: string;
  error?: string | null;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className={wide ? 'sm:max-w-xl' : 'sm:max-w-md'}
        title={title}
        description={description}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              {submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
