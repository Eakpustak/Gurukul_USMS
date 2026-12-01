import { ImportScreen } from './ImportPage';

/** Fees opening balances come in like any other import; fees turns them into a batch to approve. */
export default function OpeningImportPage() {
  return <ImportScreen entity="fee_opening_balances" />;
}
