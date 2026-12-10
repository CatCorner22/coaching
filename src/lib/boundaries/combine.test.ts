import test from "node:test";
import assert from "node:assert/strict";
import { combineRanks, needsTalk, sharedBoundaryRanks } from "./combine.ts";

test("practice uses the latest shared answers including no, unanswered, custom and locked limits", () => {
  const items = [{ id: "cuffs" }, { id: "missing" }, { id: "neck" }, { id: "custom" }];
  assert.deepEqual(sharedBoundaryRanks(items, { a: { cuffs: "no", neck: "yes", custom: "yes" }, b: { cuffs: "yes", neck: "yes", custom: "yes" } }, new Set(["neck"])),
    [{ id: "cuffs", rank: "no" }, { id: "missing", rank: "no" }, { id: "neck", rank: "no" }, { id: "custom", rank: "yes" }]);
});

test("both yes is yes", () => assert.equal(combineRanks("yes", "yes"), "yes"));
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
