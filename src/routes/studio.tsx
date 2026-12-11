import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CameraCapture, type CaptureResult } from "@/components/camera-capture";
import { GuidedStepReview } from "@/components/guided-step-review";
import { CapturedReferences } from "@/components/captured-references";
import { TonightNext } from "@/components/tonight-next";
import { LearnMediaPanel } from "@/components/learn/learn-media";
import { Button } from "@/components/ui/button";
import { getAcademyKnot, getAcademyTie, KNOTS, TIES } from "@/lib/kb";
import { tieShape } from "@/lib/kb/tie-factories";
import { useLearnProgress } from "@/lib/stores/learn-progress";
import { useNegotiate } from "@/lib/stores/negotiate";
import { useSession } from "@/lib/stores/session";
import { useSettings } from "@/lib/stores/settings";
import { practiceLessonBlocked, practiceLessonWithheld } from "@/lib/studio/practice";
import { initialStudioSelection } from "@/lib/studio/selection";
import { formatDuration } from "@/lib/utils";
import { listenForWords } from "@/lib/voice/listen";
import { playCoachVoice, stopCoachVoice } from "@/lib/voice/play";

export const Route = createFileRoute("/studio")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { tie?: string; step?: number } => ({
    tie: typeof s.tie === "string" ? s.tie : undefined,
    step:
      typeof s.step === "number" && Number.isInteger(s.step) && s.step >= 0
        ? s.step
        : typeof s.step === "string" && /^\d+$/.test(s.step)
          ? Number(s.step)
          : undefined,
  }),
  component: StudioPage,
});

function StudioPage() {
  const search = Route.useSearch();
  const last = useLearnProgress((s) => s.last);
  const [initial] = useState(() => initialStudioSelection(search, useSession.getState(), last));
  const [selection, setSelection] = useState(initial.selection);
  const [chosenStep, setChosenStep] = useState(initial.step);
  const [capture, setCapture] = useState<CaptureResult | null>(null);
  const [reviewEpoch, setReviewEpoch] = useState(0);
  const [micArmed, setMicArmed] = useState(false);
  const [micStatus, setMicStatus] = useState("");
  const settings = useSettings();
  const items = useNegotiate((s) => s.items);
  const session = useSession();
  const seenResetRevision = useRef(session.resetRevision);
  useEffect(() => {
    if (seenResetRevision.current === session.resetRevision) return;
    seenResetRevision.current = session.resetRevision;
    setChosenStep(session.stepIndex);
    setReviewEpoch((n) => n + 1);
  }, [session.resetRevision, session.stepIndex]);
  const kind = selection.startsWith("tie:") ? "tie" : "knot";
  const slug = selection.slice(selection.indexOf(":") + 1);
  const tie = kind === "tie" ? getAcademyTie(slug) : undefined;
  const knot = kind === "knot" ? getAcademyKnot(slug) : undefined;
  const lesson = tie ?? knot;
  const stepIndex = Math.min(chosenStep, Math.max(0, (lesson?.steps.length ?? 1) - 1));
  const step = lesson?.steps[stepIndex];
  const blocked = practiceLessonBlocked({ tie, knot, stepIndex, items });
  const lessonWithheld = practiceLessonWithheld({ tie, knot, items });
  const photosApproved = items.some((i) => i.id === "photos" && i.rank === "yes");
  const voiceApproved = items.some((i) => i.id === "voice" && i.rank === "yes");
  const cameraAllowed = settings.consented && photosApproved && !session.stopped;
  const contextKey = `${selection}:${stepIndex}:${JSON.stringify(items.map((i) => [i.id, i.rank]))}:${reviewEpoch}`;
  useEffect(() => {
    if (window.location.pathname.replace(/\/$/, "") !== "/studio") return;
    const state = useSession.getState();
    if (lessonWithheld) {
      state.setTie(undefined);
      return;
    }
    if (kind === "tie" && state.tieSlug !== slug) state.setTie(slug);
    if (kind === "knot" && state.knotSlug !== slug) state.setKnot(slug);
    if (useSession.getState().stepIndex !== stepIndex) state.setStep(stepIndex);
  }, [kind, slug, stepIndex, lessonWithheld]);
  useEffect(() => {
    if (!session.startedAt || session.stopped) return;
    const id = window.setInterval(() => useSession.getState().tick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session.startedAt, session.stopped]);
  useEffect(() => {
    if (session.stopped) setMicArmed(false);
  }, [session.stopped]);
  useEffect(() => {
    if (!settings.listen || !micArmed || session.stopped) return;
    return listenForWords(
      [settings.safeword, settings.yellowWord, "red", "yellow"],
      (word) => {
        if ([settings.safeword.toLowerCase(), "red"].includes(word.toLowerCase()))
          useSession.getState().stop("safeword");
        else useSession.getState().flagYellow();
      },
      (status) => {
        setMicStatus(status);
        if (["error", "unsupported", "idle"].includes(status)) setMicArmed(false);
      },
    );
  }, [settings.listen, settings.safeword, settings.yellowWord, micArmed, session.stopped]);
  useEffect(() => {
    if (session.stopped || !cameraAllowed) stopCoachVoice();
    if (!cameraAllowed) setCapture(null);
  }, [session.stopped, cameraAllowed]);
  useEffect(() => () => stopCoachVoice(), []);
  return (
    <div className="mx-auto max-w-6xl px-5 pt-8 pb-36 md:pb-8">
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 border-y border-border bg-bg px-5 py-2 md:hidden">
        {session.stopped ? (
          <Button asChild variant="danger" className="w-full">
            <Link to="/emergency">Emergency · session stopped</Link>
          </Button>
        ) : (
          <Button
            variant="danger"
            className="min-h-11 w-full"
            aria-label={`Stop the session now (safeword: ${settings.safeword})`}
            onClick={() => session.stop("safeword-button")}
          >
            Stop · {settings.safeword}
          </Button>
        )}
      </div>
      <h1 className="font-display text-4xl">Guided practice review</h1>
      <p className="mt-3 max-w-3xl text-base text-muted">
        You review; the app guides. Use the lesson reference and ask directly. The camera is a
        mirror, not a judge: pixels cannot verify a knot, consent, fit or physiology. No images or
        review answers are sent to an AI provider.
      </p>
      <div className="my-5 flex flex-wrap items-center gap-3">
        <span className="font-display text-2xl tabular-nums">
          {formatDuration(session.elapsed)}
        </span>
        <Button variant="outline" disabled={session.stopped} onClick={() => session.start()}>
          Start clock
        </Button>
        <Button variant="danger" onClick={() => session.stop("safeword-button")}>
          Stop · {settings.safeword}
        </Button>
        <Button asChild variant="outline">
          <Link to="/rig">Rig mode</Link>
        </Button>
        <Link to="/checkin" className="inline-flex min-h-11 items-center underline">
          Direct check-in
        </Link>
      </div>
      {session.startedAt && !session.stopped && (
        <div role="status" aria-live="polite">
          {Date.now() - (session.lastCheckAt ?? session.startedAt) >=
            settings.circulationMins * 60000 && (
            <p className="mb-4 rounded-lg border border-warn p-4">
              Direct-check reminder — not a safety interval. Ask about comfort, sensation, motion
              and change. Release for concern.{" "}
              <Button variant="outline" onClick={() => session.checked()}>
                Direct check completed
              </Button>
            </p>
          )}
        </div>
      )}
      {session.yellowAt !== null && !session.stopped && (
        <div role="alert" className="mb-5 rounded-lg border border-warn p-4">
          Yellow: pause adding, ask what changed and what they need.{" "}
          <Button variant="outline" onClick={() => session.clearYellow()}>
            Acknowledge yellow
          </Button>
        </div>
      )}
      {session.stopped && (
        <div role="alert" className="mb-5 rounded-lg border border-danger bg-danger/10 p-5">
          <h2 className="font-display text-2xl text-danger-text">
            Stop &amp; release — session stopped
          </h2>
          <p>Reason: {session.stopReason ?? "stopped"}. </p>
          <p>
            Release restraint. Check directly; do not wait for the app. Call local emergency
            services for an emergency.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link to="/emergency" className="inline-flex min-h-11 items-center underline">
              Emergency
            </Link>
            <Link to="/nerves" className="inline-flex min-h-11 items-center underline">
              Nerves and warning signs
            </Link>
            <Link to="/aftercare" className="inline-flex min-h-11 items-center underline">
              Aftercare
            </Link>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              setMicArmed(false);
              session.reset();
              setChosenStep(0);
            }}
          >
            Reset only after release and renewed agreement
          </Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          Lesson
          <select
            className="mt-2 min-h-11 w-full rounded-md border border-border bg-surface px-3"
            value={selection}
            onChange={(e) => {
              setSelection(e.target.value);
              setChosenStep(0);
              setCapture(null);
              stopCoachVoice();
            }}
          >
            <optgroup label="Knot lessons on empty props">
              {KNOTS.map((k) => (
                <option key={k.slug} value={`knot:${k.slug}`}>
                  {k.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Tie lessons and prop drills">
              {TIES.filter((t) => tieShape(t) !== "instructor").map((t) => (
                <option key={t.slug} value={`tie:${t.slug}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Step
          <select
            className="mt-2 min-h-11 w-full rounded-md border border-border bg-surface px-3"
            value={stepIndex}
            onChange={(e) => {
              setChosenStep(Number(e.target.value));
              setCapture(null);
              stopCoachVoice();
            }}
          >
            {lesson?.steps.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {s.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!lesson || !step ? (
        <p className="mt-6">
          Lesson not found.{" "}
          <Link to="/learn" className="underline">
            Open the beginner path
          </Link>
        </p>
      ) : (
        <>
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-border bg-surface p-4">
              <h2 className="font-display text-2xl">Step reference: {step.title}</h2>
              {blocked ? (
                <p className="mt-3 text-warn">
                  This step is not available for practice until its limits are agreed, or requires
                  qualified instruction.{" "}
                  <Link to="/negotiate" className="underline">
                    Review negotiated limits
                  </Link>
                  .
                </p>
              ) : (
                <>
                  <p className="mt-3 text-base leading-relaxed">
                    {"rigger" in step ? step.rigger : (step.do ?? step.body)}
                  </p>
                  <p className="mt-3 text-base text-muted">{step.check}</p>
                  {step.media && (
                    <LearnMediaPanel
                      media={step.media}
                      tieContext={
                        "expected" in step
                          ? {
                              pose: step.expected.pose,
                              view: step.expected.view,
                              nerves: tie?.nerves ?? [],
                            }
                          : undefined
                      }
                      className="mt-4"
                    />
                  )}
                  <Button
                    className="mt-4"
                    variant="outline"
                    disabled={session.stopped || !voiceApproved || micArmed}
                    onClick={() => void playCoachVoice(step.speak, false, { reviewed: true })}
                  >
                    Listen to this step
                  </Button>
                  <p className="mt-2 text-xs text-muted">
                    Device speech waits for the negotiated voice yes and is off while recognition is
                    armed. If no voice is available, read the complete guidance above.
                  </p>
                </>
              )}
            </section>
            <section className="rounded-lg border border-border bg-surface p-4">
              <h2 className="mb-3 font-display text-2xl">Optional camera mirror</h2>
              {!photosApproved && (
                <p className="mb-3 text-warn">
                  Camera use waits for your negotiated photos/video yes.{" "}
                  <Link to="/negotiate" className="underline">
                    Open the negotiated limits
                  </Link>
                  . You can review without a camera.
                </p>
              )}
              <CameraCapture
                key={`${selection}:${stepIndex}`}
                disabled={!cameraAllowed}
                onCapture={setCapture}
                onDiscard={() => setCapture(null)}
              />
              {capture && cameraAllowed && <CapturedReferences capture={capture} />}
              <p className="mt-3 text-sm text-muted">
                Image clarity and best-frame selection only. Stills remain in this tab's memory, not
                the Journal.
              </p>
            </section>
          </div>
          <GuidedStepReview
            key={contextKey}
            kind={kind}
            slug={slug}
            name={lesson.name}
            stepIndex={stepIndex}
            step={step}
            blocked={blocked}
          />
        </>
      )}
      {settings.listen && (
        <section className="mt-6">
          <Button
            variant="outline"
            disabled={session.stopped}
            onClick={() => setMicArmed((x) => !x)}
          >
            {micArmed ? "Disarm browser speech recognition" : "Arm browser speech recognition"}
          </Button>
          <p className="mt-2 text-sm text-muted">
            {micStatus} Browser speech recognition can fail or use a browser-vendor service. It is
            not a safeword guarantee. Keep direct and nonverbal stop signals.
          </p>
        </section>
      )}
      <TonightNext stage="Aftercare" tieSlug={kind === "tie" ? slug : null} />
    </div>
  );
}
