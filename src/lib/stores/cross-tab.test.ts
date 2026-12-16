import assert from "node:assert/strict";
import test from "node:test";
import { normalizeChecklistDone } from "./checklist.ts";
import { normalizeCompleted } from "./learn-progress.ts";
import { mergeJournalEntriesById, unionRemovedIds } from "./persist.ts";
import { normalizeNegotiationItems } from "./negotiate.ts";

test("Journal edits preserve newer revisions in either write order and respect deletion", () => {
  const old = { id: "reflection", at: 1, updatedAt: 10, notes: "Old note" };
  const fresh = { ...old, updatedAt: 20, notes: "New note" };
  for (const [incoming, existing] of [[[old], [fresh]], [[fresh], [old]]]) {
    assert.deepEqual(mergeJournalEntriesById(incoming, existing, [], [])?.entries, [fresh]);
    assert.deepEqual(mergeJournalEntriesById(incoming, existing, ["reflection"], [])?.entries, []);
  }
  const concurrent = { ...fresh, notes: "Another edit" };
  assert.deepEqual(mergeJournalEntriesById([fresh], [concurrent], [], []), mergeJournalEntriesById([concurrent], [fresh], [], []));
});

test("restoring a newer backup keeps the local reflection and truthfully reports already present", async () => {
  const { useJournal } = await import("./journal.ts");
  useJournal.setState({ entries: [], removedIds: [], nerveHits: 0 });
  useJournal.getState().addReflection({ notes: "Local edit", reflection: { partnerA: "", partnerB: "", aftercareGiven: "", aftercareNeeded: "", followUp: "" } });
  const local = useJournal.getState().entries[0];
  const result = useJournal.getState().importEntries([{ ...local, notes: "Later backup edit", updatedAt: local.updatedAt! + 100 }], []);
  assert.equal(result.alreadyPresent, 1);
  assert.equal(useJournal.getState().entries[0].notes, "Local edit");
});

test("local reflections validate empty input, edit with revision checks, survive import and cannot revive deletion", async () => {
  const { useJournal } = await import("./journal.ts");
  useJournal.setState({ entries: [], removedIds: [], nerveHits: 0 });
  const reflection = { partnerA: "Relaxed", partnerB: "Wanted space", aftercareGiven: "Water", aftercareNeeded: "Warmth", followUp: "Check in tomorrow", sessionId: "tonight-1" };
  const id = useJournal.getState().addReflection({ notes: " Empty-prop practice ", tieSlug: "single-column", reflection });
  const entry = useJournal.getState().entries[0];
  assert.equal(entry.notes, "Empty-prop practice");
  assert.deepEqual(entry.reflection, reflection);
  assert.equal(useJournal.getState().updateReflection(id, entry.updatedAt!, { notes: "Updated practice", reflection }), true);
  assert.equal(useJournal.getState().updateReflection(id, entry.updatedAt!, { notes: "Stale draft", reflection }), false);
  assert.equal(useJournal.getState().entries[0].notes, "Updated practice");
  useJournal.getState().remove(id);
  assert.equal(useJournal.getState().updateReflection(id, entry.updatedAt!, { notes: "Deleted draft", reflection }), false);
  useJournal.getState().importEntries([entry], []);
  assert.equal(useJournal.getState().entries.length, 0);
  assert.throws(() => useJournal.getState().addReflection({ notes: " ", reflection: { partnerA: "", partnerB: "", aftercareGiven: "", aftercareNeeded: "", followUp: "" } }), /at least one/);
  assert.throws(() => useJournal.getState().addReflection({ notes: "", reflection: null as never }), /at least one/);
  const restored = { ...entry, id: "restored", reflection: { ...reflection, partnerA: "x".repeat(800) } };
  useJournal.getState().importEntries([restored], []);
  assert.equal(useJournal.getState().entries[0].reflection?.partnerA.length, 400);
  assert.equal(useJournal.getState().entries[0].reflection?.sessionId, "tonight-1");
});

test("tonight retains the live session bookmark when a write fails and navigation rehydrates older storage", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const backing = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => { backing.set(key, value); },
    removeItem: (key: string) => { backing.delete(key); },
  } });
  try {
    const { useTonight } = await import("./tonight.ts");
    const { safeJsonStorage } = await import("./persist.ts");
    const originalStorage = useTonight.persist.getOptions().storage;
    try {
      useTonight.persist.setOptions({ storage: safeJsonStorage() });
      for (const tonight of [null, { id: "previous", stage: "Reflect" as const, startedAt: 1, updatedAt: 1, tieSlug: "single-column" }]) {
      useTonight.setState({ tonight });
      const saved = backing.get("knotty-tonight")!;
      const storage = globalThis.localStorage;
      const write = storage.setItem.bind(storage);
      storage.setItem = (key, value) => {
        if (key === "knotty-tonight") throw new DOMException("quota", "QuotaExceededError");
        write(key, value);
      };
      useTonight.getState().begin();
      const id = useTonight.getState().tonight!.id;
      useTonight.getState().advance("Practice", "karada");
      useTonight.getState().advance("Aftercare");
      assert.equal(useTonight.getState().tonight?.id, id);
      assert.equal(useTonight.getState().tonight?.tieSlug, "karada");
      assert.equal(useTonight.getState().tonight?.stage, "Aftercare");
      assert.equal(backing.get("knotty-tonight"), saved);
      storage.setItem = write;
      }
    } finally {
      useTonight.persist.setOptions({ storage: originalStorage });
      useTonight.setState({ tonight: null });
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    const { resetPersistFailure } = await import("./persist.ts");
    resetPersistFailure();
  }
});

test("tonight follows all five stages, retains its tie, completes only its current reflection, and restarts with a new identity", async () => {
  const { useTonight, TONIGHT_STAGES, normalizeTonight } = await import("./tonight.ts");
  useTonight.setState({ tonight: null });
  useTonight.getState().begin();
  const id = useTonight.getState().tonight!.id;
  for (const stage of TONIGHT_STAGES) {
    useTonight.getState().advance(stage, stage === "Negotiate" ? "single-column" : undefined);
    assert.equal(useTonight.getState().tonight?.stage, stage);
    assert.equal(useTonight.getState().tonight?.id, id);
  }
  assert.equal(useTonight.getState().tonight?.tieSlug, "single-column");
  useTonight.getState().finish("other-session");
  assert.equal(useTonight.getState().tonight?.completedAt, undefined);
  useTonight.getState().finish(id);
  assert.ok(useTonight.getState().tonight?.completedAt);
  const saved = useTonight.getState().tonight;
  assert.deepEqual(normalizeTonight(JSON.parse(JSON.stringify(saved))), saved);
  useTonight.getState().advance("Practice", null);
  assert.equal(useTonight.getState().tonight?.tieSlug, undefined);
  useTonight.getState().finish(id);
  assert.equal(useTonight.getState().tonight?.stage, "Practice");
  useTonight.getState().begin();
  assert.notEqual(useTonight.getState().tonight?.id, id);
  assert.equal(useTonight.getState().tonight?.stage, "Plan");
  for (const invalid of [null, {}, { ...saved, stage: "unsafe" }, { ...saved, updatedAt: Infinity }]) assert.equal(normalizeTonight(invalid), null);
});

test("a new tonight session clears the old practice clock but cannot clear a stop", async () => {
  const { useTonight } = await import("./tonight.ts");
  const { useSession } = await import("./session.ts");
  useSession.setState({ stopped: false, startedAt: 100, lastCheckAt: 200, elapsed: 300 });
  useTonight.getState().begin();
  assert.equal(useSession.getState().startedAt, null);
  assert.equal(useSession.getState().lastCheckAt, null);
  assert.equal(useSession.getState().elapsed, 0);
  useSession.getState().stop("safeword");
  useTonight.getState().begin();
  assert.equal(useSession.getState().stopped, true);
  useSession.setState({ stopped: false });
});

test("creating a missing tonight bookmark while resuming preserves the running clock", async () => {
  const { useTonight } = await import("./tonight.ts");
  const { useSession } = await import("./session.ts");
  useTonight.setState({ tonight: null });
  const startedAt = Date.now() - 5000;
  const lastCheckAt = startedAt + 1000;
  useSession.setState({ stopped: false, startedAt, lastCheckAt, elapsed: 5 });
  useTonight.getState().advance("Practice");
  assert.equal(useSession.getState().startedAt, startedAt);
  assert.equal(useSession.getState().lastCheckAt, lastCheckAt);
  assert.equal(useSession.getState().elapsed, 5);
  assert.equal(useTonight.getState().tonight?.stage, "Practice");
});

test("reflection completion follows existing session links after unlink and delete", async () => {
  const { useJournal, hasLinkedReflection } = await import("./journal.ts");
  useJournal.setState({ entries: [], removedIds: [] });
  const reflection = { partnerA: "", partnerB: "", aftercareGiven: "", aftercareNeeded: "", followUp: "", sessionId: "current" };
  const id = useJournal.getState().addReflection({ notes: "Note", reflection });
  assert.equal(hasLinkedReflection(useJournal.getState().entries, "current"), true);
  const entry = useJournal.getState().entries[0];
  useJournal.getState().updateReflection(id, entry.updatedAt!, { notes: "Note", reflection: { ...reflection, sessionId: undefined } });
  assert.equal(hasLinkedReflection(useJournal.getState().entries, "current"), false);
  useJournal.getState().remove(id);
  assert.equal(hasLinkedReflection(useJournal.getState().entries, "current"), false);
  assert.equal(hasLinkedReflection([], undefined), false);
});

test("learn progress survives a persisted map of the wrong shape", () => {
  assert.deepEqual(normalizeCompleted({ "tie:karada": 3 }), {});
  assert.deepEqual(normalizeCompleted({ "tie:karada": [2, 0, 0, "1", null] }), {
    "tie:karada": [0, 1, 2],
  });
  assert.deepEqual(normalizeCompleted("nope"), {});
});

test("checklist only adopts known ids with boolean values", () => {
  assert.deepEqual(
    normalizeChecklistDone({ shears: true, exit: false, bogus: true, water: "yes" }),
    {
      shears: true,
      exit: false,
    },
  );
});

test("checklist storage merge lets persisted explicit false clear a current tick", async () => {
  const { useChecklist } = await import("./checklist.ts");
  const options = (
    useChecklist as typeof useChecklist & {
      persist: {
        getOptions: () => {
          merge?: (persisted: unknown, current: unknown) => unknown;
        };
      };
    }
  ).persist.getOptions();
  assert.ok(options.merge);
  const merged = options.merge({ done: { consent: false, shears: true } }, {
    done: { consent: true, shears: false },
  } as never) as { done: Record<string, boolean> };
  assert.equal(merged.done.consent, false);
  assert.equal(merged.done.shears, true);
});

test("kit counts default to zero and mark the count entry as complete", async () => {
  const { useKit } = await import("./kit.ts");
  useKit.setState({ eights: 0, fours: 0, entered: false, shears: true });
  assert.equal(useKit.getState().entered, false);
  assert.equal(useKit.getState().eights, 0);
  assert.equal(useKit.getState().fours, 0);
  useKit.getState().setEights(3);
  assert.equal(useKit.getState().entered, true);
  assert.equal(useKit.getState().eights, 3);
  useKit.getState().setFours(1);
  assert.equal(useKit.getState().fours, 1);
});

test("rehydrate unions storage with entries that only exist in this tab", () => {
  const merged = mergeJournalEntriesById(
    [{ id: "stored", at: 2 }],
    [{ id: "unsaved", at: 3 }],
    [],
    [],
  );
  assert.deepEqual(
    merged?.entries.map((entry) => (entry as { id: string }).id),
    ["unsaved", "stored"],
  );
});

test("a fresh tombstone is not the first thing the cap evicts", () => {
  const existingRemoved = Array.from({ length: 200 }, (_, i) => `old-${i}`);
  const merged = mergeJournalEntriesById(
    [],
    [{ id: "keepme", at: 1 }],
    ["keepme"],
    existingRemoved,
  );
  assert.equal(merged?.entries.length, 0);
  assert.ok(merged?.removedIds.includes("keepme"));
});

test("a removed custom limit stays removed when the other tab writes", () => {
  // Item resolution keeps anything present on only one side, so without the
  // tombstones a line deleted here reappeared on the next write from the tab
  // that still had it.
  const removed = unionRemovedIds(["custom-1"], ["custom-2", "custom-1", 7]);
  assert.deepEqual(removed.sort(), ["custom-1", "custom-2"]);
  assert.deepEqual(
    normalizeNegotiationItems(
      [{ id: "custom-1", label: "Rope in the shower", rank: "yes" }],
      removed,
    ).filter((item) => item.id === "custom-1"),
    [],
  );
  assert.equal(
    normalizeNegotiationItems([{ id: "custom-3", label: "Kept line", rank: "no" }], removed).some(
      (item) => item.id === "custom-3",
    ),
    true,
  );
});

test("the tombstone cap keeps the newest removals", async () => {
  const { unionRemovedIds } = await import("./persist.ts");
  // The cap used to drop the tail, i.e. the most recent deletions, so a stale
  // tab could resurrect a limit the couple had just removed.
  const many = Array.from({ length: 400 }, (_, index) => `custom-${index}`);
  const capped = unionRemovedIds(many, ["custom-just-removed"]);
  assert.ok(capped.includes("custom-just-removed"));
  assert.equal(capped.at(-1), "custom-just-removed");
  // A repeat of an older id moves it to the newest position rather than
  // leaving it in line to be evicted.
  const refreshed = unionRemovedIds(["custom-0", "custom-1"], ["custom-0"]);
  assert.deepEqual(refreshed, ["custom-1", "custom-0"]);
});

test("one key saving does not clear another key's storage warning", async () => {
  const { safeBrowserStorage, getPersistFailure, persistFailureFor, resetPersistFailure } =
    await import("./persist.ts");
  resetPersistFailure();
  const blocked = new Set(["knotty-negotiate"]);
  const backing = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (name: string) => backing.get(name) ?? null,
      setItem: (name: string, value: string) => {
        if (blocked.has(name)) throw new DOMException("quota", "QuotaExceededError");
        backing.set(name, value);
      },
      removeItem: (name: string) => void backing.delete(name),
    },
  });
  try {
    const storage = safeBrowserStorage();
    storage.setItem("knotty-negotiate", "{}");
    assert.ok(persistFailureFor("knotty-negotiate"));
    // Recovery is per key: a settings write landing says nothing about
    // whether the negotiated limits were ever saved, and clearing the banner
    // on it hid a limit that only existed in memory.
    storage.setItem("knotty-settings", "{}");
    assert.equal(persistFailureFor("knotty-settings"), null);
    assert.ok(persistFailureFor("knotty-negotiate"));
    assert.ok(getPersistFailure());
    // Once the blocked key itself lands, the warning clears.
    blocked.clear();
    storage.setItem("knotty-negotiate", "{}");
    assert.equal(persistFailureFor("knotty-negotiate"), null);
    assert.equal(getPersistFailure(), null);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    resetPersistFailure();
  }
});

test("unreadable persisted data is preserved for export and clears after recovery", async () => {
  const { persistFailureFor, resetPersistFailure, safeJsonStorage, onPersistStatus } =
    await import("./persist.ts");
  resetPersistFailure();
  const backing = new Map<string, string>([["test-unreadable", "{not json"]]);
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const warnings: unknown[] = [];
  const statuses: unknown[] = [];
  const originalWarn = console.warn;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (name: string) => backing.get(name) ?? null,
      setItem: (name: string, value: string) => backing.set(name, value),
      removeItem: (name: string) => void backing.delete(name),
    },
  });
  console.warn = (...args: unknown[]) => warnings.push(args);
  const off = onPersistStatus((failure) => statuses.push(failure));
  try {
    const storage = safeJsonStorage<Record<string, unknown>>();
    assert.equal(storage.getItem("test-unreadable"), null);
    assert.equal(backing.get("test-unreadable.corrupt"), "{not json");
    assert.equal(backing.has("test-unreadable"), false);
    assert.equal(persistFailureFor("test-unreadable")?.reason, "unreadable");
    assert.equal(warnings.length, 1);
    storage.setItem("test-unreadable", { state: {} } as never);
    assert.equal(persistFailureFor("test-unreadable"), null);
    assert.equal(statuses.at(-1), null);
  } finally {
    off();
    console.warn = originalWarn;
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    resetPersistFailure();
  }
});

test("boundaries reports quota and blocked writes, then clears its own warning after recovery", async () => {
  const { persistFailureFor, resetPersistFailure, onPersistStatus } = await import("./persist.ts");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const backing = new Map<string, string>();
  let failure: string | null = "QuotaExceededError";
  const statuses: unknown[] = [];
  resetPersistFailure();
  const off = onPersistStatus((status) => statuses.push(status));
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failure) throw new DOMException("cannot save", failure);
        backing.set(key, value);
      },
      removeItem: (key: string) => backing.delete(key),
    },
  });
  try {
    const { useBoundaries } = await import("./boundaries.ts");
    useBoundaries.getState().setName("a", "Unsaved");
    assert.equal(useBoundaries.getState().names.a, "Unsaved");
    assert.equal(persistFailureFor("knotty-boundaries")?.reason, "quota");
    failure = "SecurityError";
    useBoundaries.getState().setNote("a", "health", "Still unsaved");
    assert.equal(persistFailureFor("knotty-boundaries")?.reason, "blocked");
    failure = null;
    useBoundaries.getState().setName("a", "Saved");
    assert.equal(persistFailureFor("knotty-boundaries"), null);
    assert.equal(statuses.at(-1), null);
    assert.equal(JSON.parse(backing.get("knotty-boundaries")!).state.names.a, "Saved");
  } finally {
    off();
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    resetPersistFailure();
  }
});

async function boundaryTabs(run: (createStore: typeof import("./boundaries.ts").createBoundariesStore, backing: Map<string, string>) => void | Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const backing = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => backing.set(key, value),
      removeItem: (key: string) => backing.delete(key),
    },
  });
  try {
    const { createBoundariesStore } = await import("./boundaries.ts");
    await run(createBoundariesStore, backing);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    const { resetPersistFailure } = await import("./persist.ts");
    resetPersistFailure();
  }
}

test("independent boundaries tabs keep both partners, per-answer edits and newer same-field edits", async () => {
  await boundaryTabs((createStore) => {
    const a = createStore();
    const b = createStore();
    a.getState().setAnswer("a", "rope", "yes");
    b.getState().setAnswer("b", "rope", "maybe");
    a.getState().setAnswer("a", "photos", "no");
    b.getState().setAnswer("a", "rope", "no");
    a.getState().setName("a", "Alice");
    b.getState().setName("b", "Bob");
    assert.deepEqual(createStore().getState().answers, { a: { rope: "no", photos: "no" }, b: { rope: "maybe" } });
    assert.deepEqual(createStore().getState().names, { a: "Alice", b: "Bob" });
  });
});

test("boundaries notes merge per field, including explicit empty notes and names", async () => {
  await boundaryTabs((createStore) => {
    const a = createStore();
    const b = createStore();
    a.getState().setNote("a", "health", "Health A");
    b.getState().setNote("a", "aftercare", "Care A");
    a.getState().setNote("b", "health", "Health B");
    b.getState().setNote("b", "aftercare", "Care B");
    a.getState().setNote("a", "health", "New health");
    const stale = a.getState();
    b.getState().setNote("a", "health", "");
    b.getState().setName("a", "");
    a.persist.getOptions().storage!.setItem("knotty-boundaries", { state: stale, version: 1 });
    const saved = createStore().getState();
    assert.deepEqual(saved.notes, { a: { health: "", aftercare: "Care A" }, b: { health: "Health B", aftercare: "Care B" } });
    assert.equal(saved.names.a, "");
  });
});

test("boundaries write-time merge preserves clears against stale snapshots and permits later answers", async () => {
  await boundaryTabs((createStore, backing) => {
    const a = createStore();
    const b = createStore();
    a.getState().setAnswer("a", "rope", "yes");
    a.getState().setNote("a", "health", "Keep this note");
    const stale = a.getState();
    b.getState().clearSide("a");
    a.persist.getOptions().storage!.setItem("knotty-boundaries", { state: stale, version: 1 });
    a.getState().setAnswer("b", "photos", "no");
    const saved = createStore().getState();
    assert.deepEqual(saved.answers, { a: {}, b: { photos: "no" } });
    assert.equal(saved.notes.a.health, "Keep this note");
    assert.equal(JSON.parse(backing.get("knotty-boundaries")!).state.fields["a:answer:rope"].value, null);
    b.getState().setAnswer("a", "rope", "maybe");
    a.getState().clearSide("b");
    assert.deepEqual(createStore().getState().answers, { a: { rope: "maybe" }, b: {} });
    b.getState().clearSide("a");
    assert.deepEqual(createStore().getState().answers, { a: {}, b: {} });
  });
});

test("boundaries recovers from malformed stamped fields and remains editable", async () => {
  await boundaryTabs((createStore, backing) => {
    backing.set("knotty-boundaries", JSON.stringify({ version: 1, state: { fields: {
      "a:answer:cuffs": null,
      "b:answer:cuffs": { value: "yes", revision: "broken" },
      "a:name": { value: {}, revision: 1 },
      "a:note:health": { value: "Valid note", revision: 1 },
    } } }));
    const store = createStore();
    assert.deepEqual(store.getState().answers, { a: {}, b: {} });
    assert.equal(store.getState().names.a, "Partner A");
    assert.equal(store.getState().notes.a.health, "Valid note");
    assert.doesNotThrow(() => store.getState().setAnswer("a", "cuffs", "no"));
    assert.equal(store.getState().answers.a.cuffs, "no");
    assert.doesNotThrow(() => store.getState().clearSide("a"));
  });
});

test("boundaries migrates unstamped snapshots without losing names, answers or notes", async () => {
  await boundaryTabs((createStore, backing) => {
    backing.set("knotty-boundaries", JSON.stringify({ version: 0, state: {
      names: { a: "Alice", b: "Bob" }, answers: { a: { rope: "yes" }, b: { photos: "no" } },
      notes: { a: { health: "Health", aftercare: "Care" }, b: { health: "", aftercare: "" } },
    } }));
    const a = createStore();
    const b = createStore();
    assert.equal(a.getState().names.a, "Alice");
    assert.equal(a.getState().notes.a.health, "Health");
    assert.equal(a.getState().answers.a.rope, "yes");
    assert.equal(JSON.parse(backing.get("knotty-boundaries")!).version, 1);
    b.getState().clearSide("a");
    a.getState().setAnswer("b", "rope", "maybe");
    assert.deepEqual(createStore().getState().answers, { a: {}, b: { photos: "no", rope: "maybe" } });
  });
});

test("boundaries rehydrates independent tabs on matching storage events", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const listeners: Array<(event: { key: string }) => void> = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    addEventListener: (name: string, callback: (event: { key: string }) => void) => {
      if (name === "storage") listeners.push(callback);
    },
  } });
  try {
    await boundaryTabs((createStore) => {
      const a = createStore();
      const b = createStore();
      a.getState().setAnswer("a", "rope", "yes");
      for (const listener of listeners) listener({ key: "unrelated" });
      assert.equal(b.getState().answers.a.rope, undefined);
      for (const listener of listeners) listener({ key: "knotty-boundaries" });
      assert.equal(b.getState().answers.a.rope, "yes");
      a.getState().clearSide("a");
      for (const listener of listeners) listener({ key: "knotty-boundaries" });
      assert.deepEqual(b.getState().answers.a, {});
    });
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
