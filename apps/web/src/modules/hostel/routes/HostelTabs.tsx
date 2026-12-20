import { HOSTEL_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

/** Rooms | Boarders | Roll-call | Outings, as the user may see them. */
export function HostelTabs() {
  const callRead = useCan(P.rollCallRead);
  const callTake = useCan(P.rollCallTake);
  const tabs = [
    ['/hostel', 'Rooms', useCan(P.setupRead)],
    ['/hostel/boarders', 'Boarders', useCan(P.stayRead)],
    ['/hostel/roll-call', 'Roll-call', callRead || callTake],
    ['/hostel/outings', 'Outings', useCan(P.outingRead)],
  ] as const;
  return <PageTabs label="Hostel" tabs={tabs} />;
}
