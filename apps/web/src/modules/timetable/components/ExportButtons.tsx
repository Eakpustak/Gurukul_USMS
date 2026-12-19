import { Download, Printer } from 'lucide-react';
import { Button } from '@usms/ui';

/** A cell that starts like a formula would run in Excel, so it's kept as text. */
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
export const toCsv = (rows: string[][]) =>
  `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`;

/** Print (or save as PDF from the print window) on a landscape page, and download for Excel. */
export function ExportButtons({ fileName, rows }: { fileName: string; rows: () => string[][] }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(rows())], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <style>{'@media print { @page { size: A4 landscape; } }'}</style>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer /> Print / PDF
      </Button>
      <Button variant="outline" onClick={download}>
        <Download /> Excel (CSV)
      </Button>
    </>
  );
}
