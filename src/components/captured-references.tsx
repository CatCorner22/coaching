import type { CaptureResult } from "@/components/camera-capture";
import { selectedReferenceFrames } from "@/lib/camera/references";

export function CapturedReferences({ capture }: { capture: CaptureResult }) {
  const frames = selectedReferenceFrames(capture);
  return (
    <section aria-label="Selected practice references" className="mt-4 grid gap-3 sm:grid-cols-3">
      {frames.map((frame, index) => <figure key={index} className="min-w-0">
        <img src={frame.src} alt={`Your practice reference ${index + 1} of ${frames.length}, not validated`}
          className="max-h-80 w-full object-contain" />
        <figcaption className="mt-1 text-xs text-muted">{frame.label} · {index + 1} of {frames.length}. Not validated.</figcaption>
      </figure>)}
    </section>
  );
}
