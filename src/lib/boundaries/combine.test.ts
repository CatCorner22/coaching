import test from "node:test";
import assert from "node:assert/strict";
import { combineRanks, needsTalk, sharedBoundaryRanks } from "./combine.ts";
import { groupBoundaryItems } from "./groups.ts";
import { useNegotiate } from "../stores/negotiate.ts";

test("every authored negotiation item has a topic without being called a custom addition", () => {
  const groups = groupBoundaryItems(useNegotiate.getState().items);
  assert.equal(groups.length, 9);
  assert.ok(groups.every((group) => group.title !== "Your added topics"));
});

test("topic groups preserve every answer object exactly once, including custom and locked rows", () => {
  const items = ["photos", "cuffs", "neck", "breath", "alone", "suspension", ...Array.from({ length: 7 }, (_, i) => `custom-${i}`)].map((id) => ({ id, rank: "no" }));
  const groups = groupBoundaryItems(items);
  assert.deepEqual(groups.flatMap((g) => g.items).map((i) => i.id).sort(), items.map((i) => i.id).sort());
  assert.ok(groups.flatMap((g) => g.items).every((i) => items.includes(i)));
  assert.deepEqual(groupBoundaryItems([]), []);
  assert.deepEqual(groups.filter((g) => g.title === "Your added topics").map((g) => g.items.length), [5, 2]);
});

test("practice uses the latest shared answers including no, unanswered, custom and locked limits", () => {
  const items = [{ id: "cuffs" }, { id: "missing" }, { id: "neck" }, { id: "custom" }];
  assert.deepEqual(sharedBoundaryRanks(items, { a: { cuffs: "no", neck: "yes", custom: "yes" }, b: { cuffs: "yes", neck: "yes", custom: "yes" } }, new Set(["neck"])),
    [{ id: "cuffs", rank: "no" }, { id: "missing", rank: "no" }, { id: "neck", rank: "no" }, { id: "custom", rank: "yes" }]);
});

test("both yes is yes", () => assert.equal(combineRanks("yes", "yes"), "yes"));
test("navigation cannot promote a negotiated no or maybe using older shared yes answers", () => {
  const answers = { a: { cuffs: "yes" as const }, b: { cuffs: "yes" as const } };
  const fields = { "a:answer:cuffs": { revision: 10 }, "b:answer:cuffs": { revision: 20 } };
  for (const rank of ["no", "maybe", "yes"] as const) {
    assert.equal(sharedBoundaryRanks([{ id: "cuffs", rank, updatedAt: 30 }], answers, new Set(), fields)[0].rank, rank);
  }
  assert.deepEqual(sharedBoundaryRanks([], answers, new Set(), fields), []);
});
test("shared yes beats untouched defaults but unanswered sheets restrict and newer explicit no wins", () => {
  const answers = { a: { cuffs: "yes" as const }, b: { cuffs: "yes" as const } };
  const fields = { "a:answer:cuffs": { revision: 10 }, "b:answer:cuffs": { revision: 20 } };
  const items = [{ id: "cuffs", rank: "no" as const }];
  assert.equal(sharedBoundaryRanks(items, answers, new Set(), fields)[0].rank, "yes");
  assert.equal(sharedBoundaryRanks(items, { a: answers.a, b: {} }, new Set(), fields)[0].rank, "no");
  assert.equal(sharedBoundaryRanks([{ ...items[0], updatedAt: 30 }], answers, new Set(), fields)[0].rank, "no");
  assert.equal(sharedBoundaryRanks([{ ...items[0], updatedAt: 5 }], answers, new Set(), fields)[0].rank, "yes");
});
test("yes and maybe is maybe", () => assert.equal(combineRanks("yes", "maybe"), "maybe"));
test("any no is no", () => {
  assert.equal(combineRanks("yes", "no"), "no");
  assert.equal(combineRanks("no", "maybe"), "no");
});
test("unanswered counts as no", () => assert.equal(combineRanks("yes", undefined), "no"));
test("different answers need a talk", () => {
  assert.equal(needsTalk("yes", "maybe"), true);
  assert.equal(needsTalk("yes", "yes"), false);
});
