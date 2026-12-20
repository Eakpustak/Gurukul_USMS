import { Landmark, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { PayBankAccounts } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
  PageHeader,
  TableScroll,
} from '@usms/ui';
import { usePayrollActions, useBankAccounts } from '../api';
import { fieldErrors } from '../errors';
import { PayrollTabs } from './PayrollTabs';
import { Shell } from './Shell';

type Row = PayBankAccounts['data'][number];

/** Staff bank accounts for the salary bank file (payroll slice 4). */
export default function BankPage() {
  const list = useBankAccounts();
  const [editing, setEditing] = useState<Row | null>(null);
  const d = list.data;
  const have = d?.data.filter((r) => r.account).length ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Payroll">
        {d
          ? `${have} of ${d.data.length} staff with bank details. Account numbers are kept sealed and shown only as their last 4 digits.`
          : 'Bank details for paying salaries.'}
      </PageHeader>
      <PayrollTabs />
      {d && !d.canSeal ? (
        <p role="alert" className="text-sm text-danger">
          Bank details can’t be saved yet: the server has no secrets key. Ask your administrator.
        </p>
      ) : null}
      {list.isError ? (
        <ErrorState detail={list.error.message} onRetry={() => void list.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : !d.data.length ? (
        <EmptyState icon={<Landmark aria-hidden />} title="No staff in use">
          Add staff in Staff first.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden p-0">
          <TableScroll>
            <table className="table-cards w-full text-sm">
              <thead className="text-left text-muted">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Staff</th>
                  <th className="px-4 py-2 font-medium">Account</th>
                  <th className="px-4 py-2 font-medium">IFSC</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {d.data.map((r) => (
                  <tr key={r.staff.id} className="border-b border-border/70 last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-medium">{r.staff.name}</div>
                      <div className="text-xs text-muted">
                        {[r.staff.designation, r.staff.employeeCode].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td data-label="Account" className="px-4 py-2">
                      {r.account ? (
                        <>
                          <span className="tabular-nums">•••• {r.account.last4}</span>
                          <div className="text-xs text-muted">
                            {[r.account.holderName, r.account.bankName].filter(Boolean).join(' · ')}
                          </div>
                        </>
                      ) : (
                        <Badge tone="warning">No bank details</Badge>
                      )}
                    </td>
                    <td data-label="IFSC" className="px-4 py-2 tabular-nums">
                      {r.account?.ifsc ?? '—'}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {d.canManage && d.canSeal ? (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                          {r.account ? <Pencil aria-hidden /> : <Plus aria-hidden />}
                          {r.account ? 'Change' : 'Add'}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      )}
      {editing ? <AccountDialog row={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function AccountDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const { saveBankAccount } = usePayrollActions();
  const [f, setF] = useState({
    holderName: row.account?.holderName ?? row.staff.name,
    accountNo: '',
    ifsc: row.account?.ifsc ?? '',
    bankName: row.account?.bankName ?? '',
  });
  const errs = fieldErrors(saveBankAccount.error);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <Shell
      title={`${row.staff.name}: bank details`}
      description={
        row.account
          ? `Now •••• ${row.account.last4}. Type the full account number again to change anything.`
          : 'Used for the salary bank file.'
      }
      onClose={onClose}
      onSubmit={() =>
        saveBankAccount.mutate(
          {
            staffId: row.staff.id,
            body: {
              holderName: f.holderName.trim(),
              accountNo: f.accountNo.replace(/\s/g, ''),
              ifsc: f.ifsc.trim(),
              bankName: f.bankName.trim() || null,
            },
          },
          {
            onSuccess: () => {
              toast.success('Bank details saved');
              onClose();
            },
          },
        )
      }
      busy={saveBankAccount.isPending}
      submit="Save"
      error={
        saveBankAccount.error && !Object.keys(errs).length ? saveBankAccount.error.message : null
      }
    >
      <Field label="Account holder’s name" error={errs.holderName}>
        {(p) => <Input {...p} maxLength={80} value={f.holderName} onChange={set('holderName')} />}
      </Field>
      <Field label="Account number" error={errs.accountNo}>
        {(p) => (
          <Input
            {...p}
            inputMode="numeric"
            autoComplete="off"
            value={f.accountNo}
            onChange={set('accountNo')}
          />
        )}
      </Field>
      <Field label="IFSC" hint="11 characters, like SBIN0001234" error={errs.ifsc}>
        {(p) => <Input {...p} maxLength={11} value={f.ifsc} onChange={set('ifsc')} />}
      </Field>
      <Field label="Bank and branch (optional)" error={errs.bankName}>
        {(p) => <Input {...p} maxLength={80} value={f.bankName} onChange={set('bankName')} />}
      </Field>
    </Shell>
  );
}
