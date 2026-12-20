import { BarcodeFormat, BrowserMultiFormatReader } from '@zxing/browser';
import { DecodeHintType } from '@zxing/library';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Dialog, DialogContent } from '@usms/ui';

/** Books carry EAN-13 (the ISBN); our own labels are Code 128. */
const HINTS = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.CODE_128]],
  [DecodeHintType.TRY_HARDER, true],
]);

function whyNot(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError')
    return 'The camera is blocked. Allow it for this site in the browser, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No camera found. Use a barcode scanner, or type the number.';
  return 'The camera didn’t open. Another app may be using it. You can type the number instead.';
}

/** The browser's camera, until it reads one barcode. The picture never leaves the computer. */
export default function CameraDialog({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const found = useEffectEvent((code: string) => {
    if (done.current) return;
    done.current = true;
    onCode(code);
  });

  useEffect(() => {
    if (!video) return;
    let closed = false;
    let stop: (() => void) | undefined;
    const start = async () => {
      // Browsers hide the camera from pages without https.
      if (!navigator.mediaDevices?.getUserMedia)
        return setError(
          'The camera only works on a secure (https) address. Type the number instead.',
        );
      try {
        const controls = await new BrowserMultiFormatReader(HINTS, {
          delayBetweenScanAttempts: 150,
        }).decodeFromConstraints(
          { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
          video,
          (result) => {
            if (result && !closed) found(result.getText());
          },
        );
        // Closed while the browser was still asking for permission.
        if (closed) controls.stop();
        else stop = () => controls.stop();
      } catch (e) {
        if (!closed) setError(whyNot(e));
      }
    };
    void start();
    return () => {
      closed = true;
      stop?.();
    };
  }, [video]);

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-lg"
        title="Scan a barcode"
        description="Hold the barcode flat in front of the camera, about a hand’s length away."
      >
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : (
          <video
            ref={setVideo}
            muted
            playsInline
            aria-label="Camera picture"
            className="aspect-video w-full rounded-lg bg-surface-2 object-cover"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
