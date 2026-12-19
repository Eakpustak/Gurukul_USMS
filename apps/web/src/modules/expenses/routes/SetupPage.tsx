import { Pencil, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { formatPaise, parseRupees, type ExpenseCategory } from '@usms/shared';
import { Badge, Button, Card, ErrorState, Field, Input, Skeleton, toast } from '@usms/ui';
import { useExpenseActions, useExpenseSetup } from '../api';
import { fieldErrors } from '../errors';
import { ExpensesTabs } from './ExpensesTabs';
import { Shell } from './Shell';

/** Expense categories (accountant) and the approval limit (principal). */
export default function SetupPage() {
  const setup = useExpenseSetup();
  const { starters, saveSettings } = useExpenseActions();
  const [editing, setEditing] = useState<ExpenseCategory | 'new' | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const d = setup.data;
  const limitText = limit ?? (d ? String(d.settings.approvalLimitPaise / 100) : '');
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">Expenses</h1>
        <p className="text-sm text-muted">
          Categories group spending; above the limit the principal approves each expense.
        </p>
      </header>
      <ExpensesTabs />
      {setup.isError ? (
        <ErrorState detail={setup.error.message} onRetry={() => void setup.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Categories</h2>
              {d.canManageCategories ? (
                <div className="flex gap-2">
                  {!d.categories.length ? (
                    <Button
                      variant="outline"
                      loading={starters.isPending}
                      onClick={() => starters.mutate()}
                    >
                      <Sparkles aria-hidden /> Starters
                    </Button>
                  ) : null}
                  <Button variant="primary" onClick={() => setEditing('new')}>
                    <Plus aria-hidden /> Category
                  </Button>
                </div>
              ) : null}
            </div>
            {!d.categories.length ? (
              <p className="text-sm text-muted">
                No categories yet.{d.canManageCategories ? ' Add the starters or your own.' : ''}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {d.categories.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-2">
                    <span className="flex-1">{c.name}</span>
                    {!c.active ? <Badge tone="neutral">Not in use</Badge> : null}
                    {d.canManageCategories ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Change ${c.name}`}
                        onClick={() => setEditing(c)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <h2 className="font-semibold">Approval limit</h2>
            <p className="text-sm text-muted">
              An expense above this waits for the principal; at or below it counts at once. Now{' '}
              {formatPaise(d.settings.approvalLimitPaise)}.
            </p>
            {d.canManageSettings ? (
              <form
                className="flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = parseRupees(limitText);
                  if (p == null) return toast.error('Enter an amount in ₹');
                  saveSettings.mutate(p, {
                    onSuccess: () => {
                      setLimit(null);
                      toast.success('Limit saved');
                    },
                    onError: (x) => toast.error(x.message),
                  });
                }}
              >
                <Field label="Limit, ₹">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="decimal"
                      className="w-40"
                      value={limitText}
                      onChange={(e) => setLimit(e.target.value)}
                    />
                  )}
                </Field>
                <Button type="submit" variant="primary" loading={saveSettings.isPending}>
                  Save
                </Button>
              </form>
            ) : (
              <p className="text-sm text-muted">The principal sets the limit.</p>
            )}
          </Card>
        </div>
      )}
      {editing ? (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function CategoryDialog({
  category,
  onClose,
}: {
  category: ExpenseCategory | null;
  onClose: () => void;
}) {
  const { addCategory, updateCategory } = useExpenseActions();
  const m = category ? updateCategory : addCategory;
  const [name, setName] = useState(category?.name ?? '');
  const [active, setActive] = useState(category?.active ?? true);
  const errs = fieldErrors(m.error);
  return (
    <Shell
      title={category ? 'Change category' : 'Add a category'}
      onClose={onClose}
      onSubmit={() =>
        category
          ? updateCategory.mutate(
              { id: category.id, body: { name: name.trim(), active } },
              { onSuccess: onClose },
            )
          : addCategory.mutate({ name: name.trim() }, { onSuccess: onClose })
      }
      busy={m.isPending}
      submit="Save"
      error={m.error && !Object.keys(errs).length ? m.error.message : null}
    >
      <Field label="Name" error={errs.name}>
        {(p) => (
          <Input {...p} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
      {category ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          In use (unticked: hidden when recording, kept on old expenses)
        </label>
      ) : null}
    </Shell>
  );
}
