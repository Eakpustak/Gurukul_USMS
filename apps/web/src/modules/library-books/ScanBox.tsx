import { ScanBarcode } from 'lucide-react';
import { useRef, type ComponentProps } from 'react';
import { Button, Input, toast } from '@usms/ui';
import { barcodeCamera } from '../../lib/documents';

/**
 * A box for a book's number. A USB or Bluetooth scanner is a keyboard: it types the code and
 * presses Enter, which sends the form. In the phone app the camera can read it too.
 */
export function ScanBox({
  value,
  onValue,
  ...rest
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onValue: (v: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const camera = barcodeCamera();
  const scan = async () => {
    try {
      const code = await camera!();
      if (!code) return;
      onValue(code);
      // Once the box shows it, as if a scanner had typed it.
      setTimeout(() => box.current?.closest('form')?.requestSubmit());
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div ref={box} className="flex min-w-0 max-w-72 flex-1 gap-2">
      <Input
        {...rest}
        autoComplete="off"
        maxLength={20}
        value={value}
        onChange={(e) => onValue(e.target.value.replace(/[^\dXx -]/g, ''))}
      />
      {camera ? (
        <Button
          type="button"
          variant="outline"
          aria-label="Scan with the camera"
          disabled={rest.disabled}
          onClick={() => void scan()}
        >
          <ScanBarcode aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
