import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  createReviewRecord,
  deriveStepQuestions,
  reviewJournalEntry,
  reviewOutcome,
  reviewActionsBlocked,
  type GuidedReviewRecord,
  type ReviewAnswer,
} from "@/lib/guided-review";
import type { KnotStep, TieStep } from "@/lib/kb/types";
import { useJournal } from "@/lib/stores/journal";
import { useSession } from "@/lib/stores/session";

export function GuidedStepReview({
  kind,
  slug,
  name,
  stepIndex,
  step,
  blocked: lessonBlocked = false,
}: {
  kind: "tie" | "knot";
  slug: string;
  name: string;
  stepIndex: number;
  step: TieStep | KnotStep;
  blocked?: boolean;
}) {
  const questions = useMemo(
    () => deriveStepQuestions(kind, slug, stepIndex, step),
    [kind, slug, stepIndex, step],
  );
  const [answers, setAnswers] = useState<Record<string, ReviewAnswer>>({});
  const [record, setRecord] = useState<GuidedReviewRecord | null>(null);
  const [status, setStatus] = useState("");
  const [savedEntryId, setSavedEntryId] = useState<string | null>(null);
  const stop = useSession((s) => s.stop);
  const stopped = useSession((s) => s.stopped);
  const [openedStopped] = useState(stopped);
  const alertRef = useRef<HTMLDivElement>(null);
  const add = useJournal((s) => s.add);
  const outcome = reviewOutcome(questions, answers);
  const blocked = reviewActionsBlocked(lessonBlocked, stopped, openedStopped, outcome);
  const complete = questions.every((q) => Boolean(answers[q.id]));
  useEffect(() => {
    if (outcome === "stop_and_release") {
      stop("self-reported-concern");
      alertRef.current?.focus();
    }
  }, [outcome, stop]);
  function snapshot() {
    return (
      record ??
      createReviewRecord({
        lesson: { kind, slug, name },
        stepIndex,
        stepTitle: step.title,
        timestamp: Date.now(),
        questions,
        answers,
      })
    );
  }
  return (
    <section className="mt-6 space-y-5" aria-label="Review this step">
      <h2 className="font-display text-2xl">Review this step</h2>
      <p className="text-base text-muted">
        You review; the app guides. Ask directly. Nothing defaults to yes or normal. These are
        self-reported answers, not proof of correct tying or safety clearance.
      </p>
      {(stopped || outcome === "stop_and_release") && (
        <div
          ref={alertRef}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-danger bg-danger/10 p-5"
        >
          <h3 className="font-display text-2xl text-danger-text">Stop &amp; release</h3>
          <p>
            Stop the activity and release restraint. Do not wait for this review. For an emergency,
            call local emergency services. Seek medical assessment for persistent or worsening
            symptoms.
          </p>
          <div className="mt-3 flex flex-wrap gap-4">
            <Link
              to="/emergency"
              className="inline-flex min-h-11 items-center text-danger-text underline"
            >
              Emergency
            </Link>
            <Link to="/nerves" className="inline-flex min-h-11 items-center underline">
              Nerves and warning signs
            </Link>
          </div>
        </div>
      )}
      {!stopped && outcome === "redo_step" && (
        <div role="status" className="rounded-lg border border-warn p-4">
          <h3 className="font-display text-xl">Redo this step</h3>
          <p>{"rigger" in step ? step.rigger : (step.do ?? step.body)}</p>
          <p className="mt-2">{step.check}</p>
          <p className="mt-2">
            Pause. If unsure, undo and return to an empty prop or qualified instruction. Do not use
            this review as permission to continue.
          </p>
        </div>
      )}
      {questions
        .filter((q) => !blocked || q.kind === "body")
        .map((q) => (
          <fieldset key={q.id} className="rounded-lg border border-border bg-surface p-4">
            <legend className="px-1 text-base">
              {q.kind === "action"
                ? "Did you complete this action? "
                : q.kind === "check"
                  ? "Can you directly confirm this check? "
                  : ""}
              {q.text}
            </legend>
            <div className="flex flex-wrap gap-2">
              {(q.kind === "body" ? ["yes", "no", "unsure"] : ["yes", "not_yet", "unsure"]).map(
                (a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={answers[q.id] === a}
                    className={`min-h-11 min-w-20 rounded-md border px-4 ${answers[q.id] === a ? "border-accent bg-accent text-accent-fg" : "border-border"}`}
                    onClick={() => {
                      setAnswers((old) => ({ ...old, [q.id]: a as ReviewAnswer }));
                      setRecord(null);
                      setSavedEntryId(null);
                      setStatus("");
                    }}
                  >
                    {a === "not_yet"
                      ? "Not yet"
                      : a === "yes"
                        ? "Yes"
                        : a === "no"
                          ? "No"
                          : "Unsure"}
                  </button>
                ),
              )}
            </div>
          </fieldset>
        ))}
      {blocked && (
        <p className="text-warn">
          Step actions wait for their negotiated limits.{" "}
          <Link to="/negotiate" className="underline">
            Review negotiated limits
          </Link>
          .
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={!complete || blocked || savedEntryId !== null}
          onClick={() => {
            const next = snapshot();
            setSavedEntryId(add(reviewJournalEntry(next)));
            setRecord(next);
            setStatus("Saved to Journal");
          }}
        >
          Save review to Journal
        </Button>
        <Button
          variant="outline"
          disabled={!complete || blocked}
          onClick={() => {
            const next = snapshot();
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(next, null, 2)], { type: "application/json" }),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = `knotty-self-review-${next.timestamp}.json`;
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setRecord(next);
            setStatus("Self-reported review exported");
          }}
        >
          Export review
        </Button>
      </div>
      <p role="status" className="text-sm text-muted">
        {status ||
          (complete
            ? "Self-reported review ready. This is not an all-clear."
            : "Answer every question to save or export. Body/consent concerns stop the session immediately.")}
      </p>
      <p className="text-sm text-muted">
        Exports are readable JSON files. Keep them private. No camera images are included.
      </p>
    </section>
  );
}
