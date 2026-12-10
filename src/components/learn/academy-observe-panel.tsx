import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CameraCapture, type CaptureResult } from "@/components/camera-capture";
import { GuidedStepReview } from "@/components/guided-step-review";
import { getAcademyKnot } from "@/lib/kb/academy";
import type { Tie } from "@/lib/kb/types";
import { useNegotiate } from "@/lib/stores/negotiate";
import { useSession } from "@/lib/stores/session";
import { missingStepLimits, missingTieLimits } from "@/lib/studio/negotiation";

export function AcademyObservePanel({
  tie,
  knotSlug,
  stepIndex,
  className,
}: {
  tie?: Tie;
  knotSlug?: string;
  stepIndex: number;
  expectedBands?: number;
  cloudVoice?: boolean;
  className?: string;
}) {
  const [capture, setCapture] = useState<CaptureResult | null>(null);
  const items = useNegotiate((s) => s.items);
  const stopped = useSession((s) => s.stopped);
  const knot = knotSlug ? getAcademyKnot(knotSlug) : undefined;
  const lesson = tie ?? knot;
  const step = lesson?.steps[stepIndex];
  const allowed = items.some((i) => i.id === "photos" && i.rank === "yes");
  const blocked = Boolean(
    tie &&
    (missingTieLimits(tie.slug, items).length ||
      (step && "rigger" in step && missingStepLimits(step, items).length)),
  );
  return (
    <section className={className}>
      <h3 className="font-display text-xl">Practice mirror &amp; self-review</h3>
      <p className="mt-2 text-sm text-muted">
        No image-based correctness claims. Compare with the reference and answer the step checks
        yourself.
      </p>
      {!allowed && (
        <p className="mt-3 text-sm text-warn">
          The camera waits for a negotiated photos/video yes.{" "}
          <Link to="/negotiate" className="underline">
            Open negotiated limits
          </Link>
          .
        </p>
      )}
      <CameraCapture
        disabled={!allowed || stopped || blocked}
        onCapture={setCapture}
        onDiscard={() => setCapture(null)}
      />
      {capture && !stopped && allowed && (
        <img
          src={capture.preview}
          alt="Your practice reference, not validated"
          className="mt-3 w-full object-contain"
        />
      )}
      {lesson && step && (
        <GuidedStepReview
          key={`${lesson.slug}:${stepIndex}:${JSON.stringify(items)}`}
          kind={tie ? "tie" : "knot"}
          slug={lesson.slug}
          name={lesson.name}
          stepIndex={stepIndex}
          step={step}
          blocked={blocked}
        />
      )}
    </section>
  );
}
