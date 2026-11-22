import { Toaster as Sonner, toast } from 'sonner';

export { toast };

/** Toasts announce via a live region (sonner). Undo toasts replace most confirm dialogs. */
export function Toaster({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast:
            '!rounded-[var(--radius-card)] !border !border-border !bg-surface-2 !text-text !shadow-card !font-sans',
          description: '!text-muted',
          actionButton: '!bg-brand !text-on-brand',
        },
      }}
    />
  );
}
