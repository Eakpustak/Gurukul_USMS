import { useRef, type ComponentProps } from 'react';
import { Input } from '@usms/ui';
import { ScanButton } from './ScanButton';

/**
 * A box for a book's number. A USB or Bluetooth scanner is a keyboard: it types the code and
 * presses Enter, which sends the form. The Scan button reads it with a camera.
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
  return (
    <div ref={box} className="flex min-w-0 max-w-72 flex-1 gap-2">
      <Input
        {...rest}
        autoComplete="off"
        maxLength={20}
        value={value}
        onChange={(e) => onValue(e.target.value.replace(/[^\dXx -]/g, ''))}
      />
      <ScanButton
        disabled={rest.disabled}
        onCode={(code) => {
          onValue(code);
          // Once the box shows it, as if a scanner had typed it.
          setTimeout(() => box.current?.closest('form')?.requestSubmit());
        }}
      />
    </div>
  );
}
