import { useParams } from '@tanstack/react-router';
import { useChildReceipt } from '../api';
import { ReceiptView } from './ReceiptPage';

const FAMILY: string = '/family';

/** Parent: a receipt of their child's, printable (fees slice 8). */
export default function ChildReceiptPage() {
  const { studentId, id } = useParams({ strict: false }) as { studentId?: string; id?: string };
  return <ReceiptView q={useChildReceipt(studentId, id)} backTo={FAMILY} backLabel="Back" />;
}
