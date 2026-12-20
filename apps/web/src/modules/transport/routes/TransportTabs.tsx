import { PageTabs } from '../../../lib/PageTabs';

/** Routes | Riders. */
export function TransportTabs() {
  const tabs = [
    ['/transport', 'Routes and vehicles'],
    ['/transport/riders', 'Riders'],
  ] as const;
  return <PageTabs label="Transport" tabs={tabs} />;
}
