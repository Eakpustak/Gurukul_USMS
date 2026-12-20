import { PageTabs } from '../../../lib/PageTabs';

/** Expenses | Categories & limit. */
export function ExpensesTabs() {
  const tabs = [
    ['/expenses', 'Expenses'],
    ['/expenses/setup', 'Categories & limit'],
  ] as const;
  return <PageTabs label="Expenses" tabs={tabs} />;
}
