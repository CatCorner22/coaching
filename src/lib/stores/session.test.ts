import assert from "node:assert/strict";
import { test } from "node:test";
import { useSession, withinSessionWindow, mergeSessionClock, mergeSessionSafety } from "./session.ts";

function fresh() {
  useSession.setState({
    tieSlug: undefined,
    furnitureSlug: undefined,
    stepIndex: 0,
    startedAt: null,
    lastCheckAt: null,
    clockRevision: 0,
    clockChangedAt: null,
    resetRevision: 0,
    elapsed: 0,
    listening: false,
    stopped: false,
    stopReason: undefined,
  });
}

test("changing the tie does not clear a safeword stop", () => {
  fresh();
  useSession.getState().stop("safeword");
  useSession.getState().setTie("karada");
  assert.equal(useSession.getState().stopped, true);
  assert.equal(useSession.getState().stopReason, "safeword");
  assert.equal(useSession.getState().tieSlug, undefined);
});

test("begin preserves a live stop when storage refused its write", async () => {
  const { useTonight } = await import("./tonight.ts");
  const { resetPersistFailure, safeJsonStorage } = await import("./persist.ts");
  const originalStorage = useSession.persist.getOptions().storage;
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let raw: string | null = null;
  let blocked = false;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => key === "knotty-session" ? raw : null,
    setItem: (key: string, value: string) => {
      if (key !== "knotty-session") return;
      if (blocked) throw new DOMException("quota", "QuotaExceededError");
      raw = value;
    }, removeItem: () => {},
  } });
  try {
    useSession.persist.setOptions({ storage: safeJsonStorage() });
    for (const offset of [-1000, 1000]) {
      blocked = false;
      fresh();
      useSession.setState({ startedAt: Date.now() + offset, lastCheckAt: Date.now() + offset, stoppedAt: null });
      blocked = true;
      useSession.getState().stop("safeword");
      assert.equal(useSession.getState().stopped, true);
      assert.equal(JSON.parse(raw!).state.stopped, false);
      useTonight.getState().begin();
      assert.equal(useSession.getState().stopped, true);
      assert.equal(useSession.getState().stopReason, "safeword");
    }
  } finally {
    useSession.persist.setOptions({ storage: originalStorage });
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    resetPersistFailure();
    fresh();
  }
});

test("setStep is a no-op after stop", () => {
  fresh();
  useSession.getState().setStep(2);
  assert.equal(useSession.getState().stepIndex, 2);
  useSession.getState().stop("coach");
  useSession.getState().setStep(3);
  assert.equal(useSession.getState().stepIndex, 2);
});

test("start is a no-op after stop; reset is the only way out", () => {
  fresh();
  useSession.getState().start();
  useSession.getState().stop("coach");
  const startedAt = useSession.getState().startedAt;
  useSession.getState().start();
  assert.equal(useSession.getState().stopped, true);
  assert.equal(useSession.getState().startedAt, startedAt);
  useSession.getState().reset();
  assert.equal(useSession.getState().stopped, false);
  assert.ok(useSession.getState().startedAt);
});

test("furniture cannot change after a halt", () => {
  fresh();
  useSession.getState().setFurniture("hismith");
  assert.equal(useSession.getState().furnitureSlug, "hismith");
  useSession.getState().stop("safeword");
  useSession.getState().setFurniture("pole");
  assert.equal(useSession.getState().furnitureSlug, "hismith");
  assert.equal(useSession.getState().stopped, true);
});

test("tick is a no-op after stop and when the second has not advanced", () => {
  fresh();
  useSession.getState().start();
  const t0 = useSession.getState().startedAt!;
  useSession.getState().tick(t0 + 2500);
  assert.equal(useSession.getState().elapsed, 2);
  useSession.getState().tick(t0 + 2800);
  assert.equal(useSession.getState().elapsed, 2);
  useSession.getState().stop("manual");
  useSession.getState().tick(t0 + 9000);
  assert.equal(useSession.getState().elapsed, 2);
});

test("tick never stores a negative elapsed under clock skew", () => {
  fresh();
  useSession.getState().start();
  const t0 = useSession.getState().startedAt!;
  useSession.getState().tick(t0 - 5000);
  assert.equal(useSession.getState().elapsed, 0);
});

test("yellow is information, not a stop", () => {
  // The knowledge base is explicit that red ends the night and yellow changes
  // it. Yellow used to call stop(), which raised the full red alert including
  // the call-emergency-services text — and a yellow that ends the scene is a
  // yellow people stop saying.
  const s = useSession.getState();
  s.reset();
  s.flagYellow();
  assert.equal(useSession.getState().stopped, false, "yellow must not stop the session");
  assert.ok(useSession.getState().yellowAt, "yellow must raise its own flag");

  // Re-flagging while one already stands must not restart the clock on a
  // check-in that has not happened yet.
  const first = useSession.getState().yellowAt;
  s.flagYellow();
  assert.equal(useSession.getState().yellowAt, first);

  // The top clears it after actually checking in.
  s.clearYellow();
  assert.equal(useSession.getState().yellowAt, null);

  // Red supersedes an outstanding yellow rather than stacking with it.
  s.flagYellow();
  s.stop("safeword");
  assert.equal(useSession.getState().stopped, true);
  assert.equal(useSession.getState().yellowAt, null);
  assert.equal(useSession.getState().stopReason, "safeword");

  // A yellow cannot be raised on top of a stop.
  s.flagYellow();
  assert.equal(useSession.getState().yellowAt, null);

  // Reset clears both.
  s.reset();
  assert.equal(useSession.getState().stopped, false);
  assert.equal(useSession.getState().yellowAt, null);
  assert.equal(useSession.getState().stopReason, undefined);
});

test("a stop called late in a long session survives a reload", async () => {
  const { withinSessionWindow } = await import("./session.ts");
  const longAgo = Date.now() - 13 * 60 * 60_000;
  // Judging the snapshot by its start time alone expired a stop that was
  // called seconds ago, so a reload came back unstopped mid-scene.
  assert.equal(
    withinSessionWindow({ startedAt: longAgo, lastCheckAt: longAgo }),
    false,
  );
  assert.equal(
    withinSessionWindow({
      startedAt: longAgo,
      lastCheckAt: longAgo,
      stopped: true,
      stopReason: "safeword",
      stoppedAt: Date.now() - 5_000,
    }),
    true,
  );
});

test("a write that storage refused is retried, not cached as saved", async () => {
  const { unchangedWriteSkippingStorage } = await import("./session.ts");
  const { resetPersistFailure } = await import("./persist.ts");
  resetPersistFailure();
  let blocked = true;
  const written: string[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: (_name: string, value: string) => {
        if (blocked) throw new DOMException("quota", "QuotaExceededError");
        written.push(value);
      },
      removeItem: () => undefined,
    },
  });
  try {
    const storage = unchangedWriteSkippingStorage<{ state: { stopped: boolean } }>();
    const payload = { state: { stopped: true }, version: 0 } as never;
    storage.setItem("knotty-session", payload);
    assert.deepEqual(written, []);
    // Same payload, storage recovered: skipping it because the identical write
    // was "already made" meant a called stop never reached disk.
    blocked = false;
    storage.setItem("knotty-session", payload);
    assert.equal(written.length, 1);
    // A genuinely unchanged write after a successful one is still skipped.
    storage.setItem("knotty-session", payload);
    assert.equal(written.length, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
    resetPersistFailure();
  }
});

test("a stale tab cannot erase a stop another tab called", async () => {
  const { mergeSessionSafety } = await import("./session.ts");
  const stopped = {
    stopped: true,
    stopReason: "safeword",
    stoppedAt: Date.now() - 5_000,
    startedAt: Date.now() - 13 * 60 * 60_000,
  };

  // The stale tab is still ticking a running session and writes the whole blob.
  const stale = {
    stopped: false,
    stopReason: undefined,
    stoppedAt: null,
    startedAt: stopped.startedAt,
  };
  const merged = mergeSessionSafety(stale, stopped);
  assert.equal(merged.stopped, true);
  assert.equal(merged.stopReason, "safeword");
  assert.equal(merged.stoppedAt, stopped.stoppedAt);

  // A session that provably began after the stop is a restart, and clears it.
  const restarted = {
    stopped: false,
    stopReason: undefined,
    stoppedAt: null,
    startedAt: Date.now(),
  };
  assert.equal(mergeSessionSafety(restarted, stopped).stopped, false);

  // A tab holding the same stop writes its own payload untouched.
  assert.equal(mergeSessionSafety(stopped, stopped), stopped);

  // Nothing stored, nothing to protect.
  assert.equal(mergeSessionSafety(stale, null), stale);
});

test("a stopped session outside the safety window is cleared", async () => {
  const { mergeSessionSafety } = await import("./session.ts");
  const stale = {
    startedAt: Date.now() - 13 * 60 * 60_000,
    stopped: true,
    stopReason: "safeword",
    stoppedAt: Date.now() - 13 * 60 * 60_000,
  };
  const merged = mergeSessionSafety(
    { startedAt: Date.now(), stopped: false, stoppedAt: null, stopReason: undefined },
    stale,
  );
  assert.equal(merged.stopped, false);
  assert.equal(merged.stoppedAt, null);
  assert.equal(merged.stopReason, undefined);
});

test("clock clears are current snapshots and defeat stale tab clock writes", () => {
  fresh();
  useSession.setState({ startedAt: Date.now() - 10000, lastCheckAt: Date.now() - 5000 });
  const stale = { ...useSession.getState() };
  useSession.getState().clearClock();
  const cleared = { ...useSession.getState() };
  const merge = useSession.persist.getOptions().merge!;
  assert.equal(withinSessionWindow(cleared), true);
  assert.equal(merge(cleared, stale).startedAt, null);
  assert.equal(merge(stale, cleared).startedAt, null);
  assert.equal(merge(stale, cleared).lastCheckAt, null);
  useSession.getState().start();
  const restarted = { ...useSession.getState() };
  assert.ok(restarted.startedAt);
  assert.equal(merge(cleared, restarted).startedAt, restarted.startedAt);
  fresh();
});

test("a fresh check-in cannot resurrect an expired clock with a legacy clear marker", () => {
  const old = Date.now() - 13 * 60 * 60_000;
  const expired = { startedAt: old, lastCheckAt: old, clockClearedAt: old - 1000 };
  const checked = { startedAt: null, lastCheckAt: Date.now() };
  assert.equal(mergeSessionClock(checked, expired).startedAt, null);
});

test("new clocks never inherit future timestamps after a backward correction", () => {
  fresh();
  useSession.setState({ startedAt: Date.now() + 60000, lastCheckAt: Date.now() + 61000 });
  useSession.getState().clearClock();
  useSession.getState().start();
  assert.ok(useSession.getState().startedAt! <= Date.now());
  fresh();
});

test("a revisioned clear defeats older starts even after a recent check-in", () => {
  const now = Date.now();
  const clear = { clockRevision: 4, clockChangedAt: now, startedAt: null, lastCheckAt: null };
  const stale = { clockRevision: 3, clockChangedAt: now - 1000, startedAt: now - 1000, lastCheckAt: now + 1000 };
  for (const [incoming, existing] of [[clear, stale], [stale, clear]]) {
    assert.equal(mergeSessionClock(incoming, existing).startedAt, null);
    assert.equal(mergeSessionClock(incoming, existing).lastCheckAt, null);
    assert.equal(mergeSessionClock(incoming, existing).clockRevision, 4);
  }
  assert.equal(mergeSessionClock({ ...stale, clockRevision: NaN }, clear).startedAt, null);
  assert.equal(mergeSessionClock({}, null).startedAt, null);
});

test("expired hydration retains a clear revision before the first new check-in", () => {
  fresh();
  const old = Date.now() - 13 * 60 * 60_000;
  const expired = { startedAt: old, lastCheckAt: old, clockClearedAt: old - 1000 };
  const hydrated = useSession.persist.getOptions().merge!(expired, useSession.getState());
  assert.equal(hydrated.startedAt, null);
  assert.ok(hydrated.clockRevision > 0);
  assert.equal(mergeSessionClock({ ...hydrated, lastCheckAt: Date.now() }, expired).startedAt, null);
});

test("same-millisecond clears and starts order by revision, not future timestamps", () => {
  fresh();
  const original = Date.now;
  const now = original();
  Date.now = () => now;
  try {
    useSession.getState().clearClock();
    const clear = { ...useSession.getState() };
    useSession.getState().start();
    const started = { ...useSession.getState() };
    assert.equal(started.startedAt, now);
    assert.ok(started.clockRevision > clear.clockRevision);
    assert.equal(mergeSessionClock(clear, started).startedAt, now);
    useSession.getState().tick(now + 5000);
    assert.equal(useSession.getState().elapsed, 5);
  } finally {
    Date.now = original;
    fresh();
  }
});

test("only an explicit reset can supersede a stop after a backward clock correction", () => {
  fresh();
  const original = Date.now;
  const now = original();
  try {
    Date.now = () => now;
    useSession.getState().start();
    useSession.getState().stop("safeword");
    const stopped = { ...useSession.getState() };
    Date.now = () => now - 60000;
    useSession.getState().reset();
    const reset = { ...useSession.getState() };
    assert.equal(reset.startedAt, now - 60000);
    assert.equal(mergeSessionSafety(reset, stopped).stopped, false);
    assert.equal(mergeSessionSafety({ ...reset, resetRevision: 0 }, stopped).stopped, true);
    assert.equal(mergeSessionSafety({ ...reset, resetRevision: reset.clockRevision + 1 }, stopped).stopped, true);
    assert.equal(mergeSessionSafety(stopped, reset).stopped, false);
  } finally {
    Date.now = original;
    fresh();
  }
});
