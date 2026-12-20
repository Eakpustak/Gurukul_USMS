import { PageTabs } from '../../../lib/PageTabs';

/** Monthly payroll | Salaries | Pay heads & templates | Bank accounts. */
export function PayrollTabs() {
  const tabs = [
    ['/payroll/runs', 'Monthly payroll'],
    ['/payroll', 'Salaries'],
    ['/payroll/setup', 'Pay heads & templates'],
    ['/payroll/bank', 'Bank accounts'],
  ] as const;
  return <PageTabs label="Payroll" tabs={tabs} />;
}
