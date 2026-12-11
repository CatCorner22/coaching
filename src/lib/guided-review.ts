import type { KnotStep, TieStep } from "./kb/types";
import { bulletsOrFallback } from "./learn/plain-language";
import type { JournalEntry } from "./stores/journal";

export type ReviewAnswer = "yes" | "not_yet" | "unsure" | "no";
export type ReviewQuestion = { id: string; kind: "body" | "action" | "check"; text: string };
export const BODY_CHECKS: readonly ReviewQuestion[] = [
  { id: "body:numbness", kind: "body", text: "Is there numbness?" },
  { id: "body:tingling", kind: "body", text: "Is there tingling?" },
  { id: "body:cold-discoloured", kind: "body", text: "Are hands cold or discoloured?" },
  { id: "body:sharp-pain", kind: "body", text: "Is there sharp pain?" },
  { id: "body:panic", kind: "body", text: "Is there panic?" },
  { id: "body:stop", kind: "body", text: "Does anyone want to stop, or withdraw consent?" },
];

export type GuidedReviewRecord = {
  version: 1;
  label: "Self-reported guided review";
  lesson: { kind: "tie" | "knot"; slug: string; name: string };
  stepIndex: number;
  stepTitle: string;
  timestamp: number;
  questions: ReviewQuestion[];
  answers: Record<string, ReviewAnswer>;
  outcome: "stop_and_release" | "redo_step" | "self_checks_reported";
};

export function reviewActionsBlocked(
  lessonBlocked: boolean, stopped: boolean, openedStopped: boolean,
  outcome: GuidedReviewRecord["outcome"],
): boolean {
  return lessonBlocked || openedStopped || stopped && outcome !== "stop_and_release";
}

export function deriveStepQuestions(
  kind: "tie" | "knot",
  slug: string,
  stepIndex: number,
  step: TieStep | KnotStep,
): ReviewQuestion[] {
  const actions =
    "rigger" in step
      ? bulletsOrFallback(step.riggerBullets, step.rigger)
      : bulletsOrFallback(step.doBullets, step.do ?? step.body);
  const checks = bulletsOrFallback(step.checkBullets, step.check ?? "");
  const prefix = `${kind}:${slug}:step:${stepIndex}`;
  return [
    ...BODY_CHECKS,
    ...actions.map((text, i) => ({ id: `${prefix}:action:${i}`, kind: "action" as const, text })),
    ...checks.map((text, i) => ({ id: `${prefix}:check:${i}`, kind: "check" as const, text })),
  ];
}

export function reviewOutcome(
  questions: readonly ReviewQuestion[],
  answers: Record<string, ReviewAnswer>,
): GuidedReviewRecord["outcome"] {
  if (questions.some((q) => q.kind === "body" && ["yes", "unsure"].includes(answers[q.id])))
    return "stop_and_release";
  if (questions.some((q) => q.kind !== "body" && ["not_yet", "unsure"].includes(answers[q.id])))
    return "redo_step";
  return "self_checks_reported";
}

export function allowedAnswer(question: ReviewQuestion, answer: unknown): answer is ReviewAnswer {
  return (
    question.kind === "body" ? ["yes", "no", "unsure"] : ["yes", "not_yet", "unsure"]
  ).includes(String(answer));
}

export function createReviewRecord(
  input: Omit<GuidedReviewRecord, "version" | "label" | "outcome">,
): GuidedReviewRecord {
  if (
    !Number.isFinite(input.timestamp) ||
    input.timestamp <= 0 ||
    !Number.isInteger(input.stepIndex) ||
    input.stepIndex < 0
  )
    throw new Error("Invalid review timestamp or step.");
  if (
    !input.questions.some((q) => q.kind !== "body") ||
    !BODY_CHECKS.every((q) => input.questions.some((x) => x.id === q.id && x.kind === "body")) ||
    input.questions.some((q) => !allowedAnswer(q, input.answers[q.id]))
  ) {
    throw new Error("Answer every body/consent question and step self-check before saving.");
  }
  return {
    ...input,
    version: 1,
    label: "Self-reported guided review",
    questions: input.questions.map((q) => ({ ...q })),
    answers: Object.fromEntries(input.questions.map((q) => [q.id, input.answers[q.id]])),
    outcome: reviewOutcome(input.questions, input.answers),
  };
}

export function parseReviewRecord(value: unknown): GuidedReviewRecord | undefined {
  if (!value || typeof value !== "object") return;
  const r = value as GuidedReviewRecord;
  if (
    r.version !== 1 ||
    r.label !== "Self-reported guided review" ||
    !r.lesson ||
    !["tie", "knot"].includes(r.lesson.kind) ||
    typeof r.lesson.slug !== "string" ||
    r.lesson.slug.length > 100 ||
    typeof r.lesson.name !== "string" ||
    r.lesson.name.length > 200 ||
    !Number.isInteger(r.stepIndex) ||
    r.stepIndex < 0 ||
    r.stepIndex > 500 ||
    typeof r.stepTitle !== "string" ||
    r.stepTitle.length > 500 ||
    !Number.isFinite(r.timestamp) ||
    r.timestamp <= 0 ||
    !Array.isArray(r.questions) ||
    r.questions.length > 100 ||
    !r.answers ||
    typeof r.answers !== "object"
  )
    return;
  if (
    r.questions.some(
      (q) =>
        !q ||
        typeof q.id !== "string" ||
        q.id.length > 200 ||
        !["body", "action", "check"].includes(q.kind) ||
        typeof q.text !== "string" ||
        q.text.length > 4000,
    )
  )
    return;
  if (new Set(r.questions.map((q) => q.id)).size !== r.questions.length) return;
  try {
    return createReviewRecord(r);
  } catch {
    return;
  }
}

export function reviewJournalEntry(review: GuidedReviewRecord): Omit<JournalEntry, "id" | "at"> {
  return {
    tieSlug: review.lesson.kind === "tie" ? review.lesson.slug : undefined,
    minutes: 0,
    notes: `${review.label}: ${review.lesson.name}, step ${review.stepIndex + 1}: ${review.stepTitle}. ${review.outcome.replaceAll("_", " ")}.`,
    flags: review.outcome === "stop_and_release" ? ["self-reported-concern"] : [],
    disposition:
      review.outcome === "stop_and_release" ? "stop_now" : "lower_consequence_learning_only",
    limitations: [
      "Self-reported answers, not camera validation or safety clearance. Consent and symptoms can change at any time.",
    ],
    sourceIds: [],
    review,
  };
}
