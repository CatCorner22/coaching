import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CameraCapture, type CaptureResult } from "@/components/camera-capture";
import { GuidedStepReview } from "@/components/guided-step-review";
import { CapturedReferences } from "@/components/captured-references";
import { getAcademyKnot } from "@/lib/kb/academy";
import type { Tie } from "@/lib/kb/types";
import { useNegotiate } from "@/lib/stores/negotiate";
import { useSession } from "@/lib/stores/session";
import { practiceLessonBlocked } from "@/lib/studio/practice";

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
  const blocked = practiceLessonBlocked({ tie, knot, stepIndex, items });
  useEffect(() => {
    if (stopped || !allowed || blocked) setCapture(null);
  }, [stopped, allowed, blocked]);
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
      {capture && !stopped && allowed && !blocked && <CapturedReferences capture={capture} />}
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
