import { Dialog, DialogContent, Kbd } from '@usms/ui';
import type { NavEntry } from './nav';

/** The keyboard shortcuts list (`?`), loaded the first time it opens. */
export function ShortcutsHelp({
  open,
  onOpenChange,
  pages,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: NavEntry[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Keyboard shortcuts"
        description="Work faster without leaving the keyboard."
      >
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-3 text-sm">
          <dt>Search or jump anywhere</dt>
          <dd className="flex gap-1">
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </dd>
          {pages
            .filter((p) => p.shortcut)
            .map((p) => (
              <div key={p.to} className="contents">
                <dt>Go to {p.label}</dt>
                <dd className="flex gap-1">
                  {p.shortcut!.split(' ').map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </dd>
              </div>
            ))}
          <dt>Collapse or expand the sidebar</dt>
          <dd className="flex gap-1">
            <Kbd>⌘</Kbd>
            <Kbd>B</Kbd>
          </dd>
          <dt>Show this list</dt>
          <dd>
            <Kbd>?</Kbd>
          </dd>
        </dl>
      </DialogContent>
    </Dialog>
  );
}
