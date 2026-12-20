import { ScanBarcode } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Button, toast } from '@usms/ui';
import { barcodeCamera } from '../../lib/documents';

// The barcode reader is large; only people who scan with a camera download it.
const CameraDialog = lazy(() => import('./CameraDialog'));

/** Reads a barcode with the phone app's camera, or the computer's in a browser. */
export function ScanButton({
  onCode,
  disabled,
}: {
  onCode: (code: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const phone = barcodeCamera();
  const scan = async () => {
    if (!phone) return setOpen(true);
    try {
      const code = await phone();
      if (code) onCode(code);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="shrink-0"
        aria-label="Scan with the camera"
        disabled={disabled}
        onClick={() => void scan()}
      >
        <ScanBarcode aria-hidden /> Scan
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <CameraDialog
            onClose={() => setOpen(false)}
            onCode={(code) => {
              setOpen(false);
              onCode(code);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}
