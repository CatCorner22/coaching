import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  BODY_CHECKS,
  createReviewRecord,
  deriveStepQuestions,
  parseReviewRecord,
  reviewJournalEntry,
  reviewOutcome,
  reviewActionsBlocked,
  type ReviewAnswer,
} from "./guided-review.ts";
import { getAcademyKnot, getAcademyTie } from "./kb/academy.ts";
import { useJournal } from "./stores/journal.ts";

const tie = getAcademyTie("single-column")!;

test("export status is independent of a review's saved Journal identity", () => {
  const source = readFileSync("src/components/guided-step-review.tsx", "utf8");
  assert.match(source, /disabled=\{!complete \|\| blocked \|\| savedEntryId !== null\}/);
  assert.match(source, /setSavedEntryId\(add\(reviewJournalEntry\(next\)\)\)/);
  assert.doesNotMatch(source, /disabled=\{[^}]*status/);
  assert.match(source, /setRecord\(null\);\s*setSavedEntryId\(null\)/);
});

test("a stopped session cannot open a fresh actionable review after a remount", () => {
  assert.equal(reviewActionsBlocked(false, false, false, "self_checks_reported"), false);
  assert.equal(reviewActionsBlocked(false, true, true, "self_checks_reported"), true);
  assert.equal(reviewActionsBlocked(false, true, true, "stop_and_release"), true);
  assert.equal(reviewActionsBlocked(false, true, false, "stop_and_release"), false);
  assert.equal(reviewActionsBlocked(false, true, false, "self_checks_reported"), true);
  assert.equal(reviewActionsBlocked(true, false, false, "self_checks_reported"), true);
});
const questions = deriveStepQuestions("tie", tie.slug, 0, tie.steps[0]);
const answers = Object.fromEntries(
  questions.map((q) => [q.id, q.kind === "body" ? "no" : "yes"]),
) as Record<string, ReviewAnswer>;
const input = {
  lesson: { kind: "tie" as const, slug: tie.slug, name: tie.name },
  stepIndex: 0,
  stepTitle: tie.steps[0].title,
  timestamp: 1700000000000,
  questions,
  answers,
};

test("questions derive stable IDs and existing actions/checks without invented construction", () => {
  assert.deepEqual(questions.slice(0, BODY_CHECKS.length), BODY_CHECKS);
  const authored = [...(tie.steps[0].riggerBullets ?? []), ...(tie.steps[0].checkBullets ?? [])];
  assert.ok(authored.length > 0);
  for (const q of questions.filter((q) => q.kind !== "body")) {
    assert.ok(authored.includes(q.text));
    assert.match(q.id, /^tie:single-column:step:0:(action|check):\d+$/);
  }
  const knot = getAcademyKnot("somerville-bowline")!;
  assert.ok(deriveStepQuestions("knot", knot.slug, 0, knot.steps[0]).length > BODY_CHECKS.length);
});

test("every body/consent yes escalates; uncertainty also stops conservatively", () => {
  for (const q of BODY_CHECKS)
    for (const answer of ["yes", "unsure"] as const) {
      assert.equal(reviewOutcome(questions, { ...answers, [q.id]: answer }), "stop_and_release");
    }
});

test("step not-yet/unsure requests redo, never safety clearance", () => {
  const action = questions.find((q) => q.kind === "action")!;
  for (const answer of ["not_yet", "unsure"] as const)
    assert.equal(reviewOutcome(questions, { ...answers, [action.id]: answer }), "redo_step");
  assert.equal(reviewOutcome(questions, answers), "self_checks_reported");
});

test("empty, partial and invalid answers cannot produce a saved review", () => {
  assert.throws(() => createReviewRecord({ ...input, answers: {} }), /Answer every/);
  assert.throws(() => createReviewRecord({ ...input, questions: [] }), /Answer every/);
  assert.throws(
    () => createReviewRecord({ ...input, answers: { ...answers, [BODY_CHECKS[0].id]: "not_yet" } }),
    /Answer every/,
  );
  assert.equal(parseReviewRecord(null), undefined);
  assert.equal(parseReviewRecord({}), undefined);
});

test("record snapshots are self-reported, timestamped and exportable without media", () => {
  const record = createReviewRecord(input);
  assert.equal(record.label, "Self-reported guided review");
  assert.equal(record.timestamp, input.timestamp);
  assert.deepEqual(parseReviewRecord(JSON.parse(JSON.stringify(record))), record);
  assert.notEqual(record.answers, input.answers);
  assert.notEqual(record.questions, input.questions);
  assert.doesNotMatch(JSON.stringify(record), /data:image|jpegs|previewObservation/);
  assert.equal(parseReviewRecord({ ...record, timestamp: -1 }), undefined);
  assert.equal(
    parseReviewRecord({ ...record, questions: [...record.questions, record.questions[0]] }),
    undefined,
  );
});

test("Journal saves the complete review and preserves it through normalization/import", () => {
  useJournal.setState({ entries: [], removedIds: [] });
  const record = createReviewRecord(input);
  const id = useJournal.getState().add(reviewJournalEntry(record));
  assert.deepEqual(useJournal.getState().entries.find((e) => e.id === id)?.review, record);
  useJournal
    .getState()
    .importEntries([{ ...reviewJournalEntry(record), id: "imported", at: input.timestamp }], []);
  assert.deepEqual(useJournal.getState().entries.find((e) => e.id === "imported")?.review, record);
  assert.equal(
    reviewJournalEntry(
      createReviewRecord({ ...input, answers: { ...answers, [BODY_CHECKS[0].id]: "yes" } }),
    ).disposition,
    "stop_now",
  );
});

test("runtime source has no provider URL, key or paid AI dispatch", () => {
  function walk(path: string): string[] {
    return readdirSync(path, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(path, e.name)) : [join(path, e.name)],
    );
  }
  for (const path of [...walk("src"), ...walk("server")].filter(
    (p) => /\.(?:ts|tsx|js|mjs)$/.test(p) && !p.includes(".test."),
  )) {
    assert.doesNotMatch(
      readFileSync(path, "utf8"),
      /api\.x\.ai|XAI_API_KEY|XAI_REQUIRE_ZERO_DATA_RETENTION|analyzeRope|grokChat|requestGrokVoice|speakCoach/,
      path,
    );
  }
});
