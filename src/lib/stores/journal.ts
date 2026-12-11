import { create } from "zustand";
import { randomId } from "@/lib/random-id";
import { parseReviewRecord, type GuidedReviewRecord } from "@/lib/guided-review";
import { persist } from "zustand/middleware";
import type { Disposition, SourceId } from "@/lib/observation/report";
import { SAFETY_SOURCE_IDS } from "@/lib/kb/sources";
import { summarizeImport, type ImportSummary } from "@/lib/journal-backup";
import {
  adoptPersistKey,
  journalMergingStorage,
  mergeJournalEntriesById,
  syncPersistedAcrossTabs,
} from "./persist";

export type JournalEntry = {
  reflection?: Reflection;
  updatedAt?: number;
  review?: GuidedReviewRecord;
  id: string;
  at: number;
  tieSlug?: string;
  minutes: number;
  notes: string;
  flags: string[];
  disposition: Disposition;
  limitations: string[];
  sourceIds: SourceId[];
};

export type Reflection = {
  partnerA: string;
  partnerB: string;
  aftercareGiven: string;
  aftercareNeeded: string;
  followUp: string;
  sessionId?: string;
};

export type ReflectionInput = { notes: string; tieSlug?: string; reflection: Reflection };

export function hasLinkedReflection(entries: readonly JournalEntry[], sessionId?: string): boolean {
  return Boolean(sessionId && entries.some((entry) => entry.reflection?.sessionId === sessionId));
}

function normalizeReflection(value: unknown): Reflection | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const text = (key: string) => typeof row[key] === "string" ? row[key].trim().slice(0, 400) : "";
  return {
    partnerA: text("partnerA"), partnerB: text("partnerB"),
    aftercareGiven: text("aftercareGiven"), aftercareNeeded: text("aftercareNeeded"),
    followUp: text("followUp"), sessionId: text("sessionId").slice(0, 100) || undefined,
  };
}

function reflectionFields(input: ReflectionInput): ReflectionInput {
  const reflection = normalizeReflection(input.reflection);
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 400) : "";
  if (!reflection || ![notes, reflection.partnerA, reflection.partnerB,
    reflection.aftercareGiven, reflection.aftercareNeeded, reflection.followUp].some(Boolean)) {
    throw new Error("Write at least one reflection before saving.");
  }
  return { notes, reflection, tieSlug: typeof input.tieSlug === "string" ? input.tieSlug.trim().slice(0, 100) || undefined : undefined };
}

type JournalState = {
  entries: JournalEntry[];
  /**
   * Ids of deleted entries, so a stale tab's older copy cannot resurrect them
   * when the two are unioned. Bounded; the union keeps both sides' tombstones.
   */
  removedIds: string[];
  nerveHits: number;
  add: (e: Omit<JournalEntry, "id" | "at">) => string;
  addReflection: (input: ReflectionInput) => string;
  updateReflection: (id: string, expectedUpdatedAt: number, input: ReflectionInput) => boolean;
  remove: (id: string) => void;
  clear: () => void;
  /** Merge a decrypted backup in, never replacing what is already here. */
  importEntries: (entries: readonly unknown[], removedIds: readonly string[]) => ImportSummary;
};

const DISPOSITIONS = new Set<Disposition>([
  "stop_now",
  "do_not_proceed",
  "pause_and_correct",
  "insufficient_view",
  "lower_consequence_learning_only",
  "no_visible_concern_not_clearance",
]);
const SOURCE_IDS = new Set<SourceId>(SAFETY_SOURCE_IDS);

/**
 * A stable id for a row that has none.
 *
 * The old fallback was the row's position in the file, so the first id-less row
 * of every file collided: a second file's entry was silently dropped as
 * "already here". Content decides identity instead, so the same row imported
 * twice still dedupes and two different rows do not.
 */
function contentId(row: Partial<JournalEntry>, at: number): string {
  const material = `${at}|${row.minutes ?? ""}|${String(row.notes ?? "")}|${row.tieSlug ?? ""}${row.reflection ? `|${JSON.stringify(normalizeReflection(row.reflection))}` : ""}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < material.length; i += 1) {
    hash ^= material.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `legacy-${hash.toString(36)}-${material.length}`;
}

function normalizeJournalEntry(value: unknown): JournalEntry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<JournalEntry>;
  const at = Number(row.at);
  const minutes = Number(row.minutes);
  const disposition = DISPOSITIONS.has(row.disposition as Disposition)
    ? (row.disposition as Disposition)
    : "insufficient_view";
  return {
    id:
      typeof row.id === "string" && row.id
        ? row.id.slice(0, 100)
        : contentId(row, Number.isFinite(at) ? at : 0),
    at: Number.isFinite(at) && at > 0 ? at : Date.now(),
    updatedAt: typeof row.updatedAt === "number" && Number.isFinite(row.updatedAt) && row.updatedAt > 0
      ? row.updatedAt : undefined,
    reflection: normalizeReflection(row.reflection),
    tieSlug: typeof row.tieSlug === "string" ? row.tieSlug.slice(0, 100) : undefined,
    minutes: Number.isFinite(minutes) ? Math.max(0, Math.min(24 * 60, Math.round(minutes))) : 0,
    notes: String(row.notes ?? "").slice(0, 400),
    flags: Array.isArray(row.flags)
      ? row.flags.filter((flag): flag is string => typeof flag === "string").slice(0, 20).map((flag) => flag.slice(0, 80))
      : [],
    disposition,
    review: parseReviewRecord(row.review),
    limitations: Array.isArray(row.limitations)
      ? row.limitations.filter((item): item is string => typeof item === "string").slice(0, 6).map((item) => item.slice(0, 240))
      : ["Legacy entry: no structured limitation record was stored."],
    sourceIds: Array.isArray(row.sourceIds)
      ? row.sourceIds.filter((source): source is SourceId => SOURCE_IDS.has(source as SourceId)).slice(0, 12)
      : [],
  };
}

adoptPersistKey("knotty-journal", "musubi-journal");

export const useJournal = create<JournalState>()(
  persist(
    (set, get) => ({
      entries: [],
      removedIds: [],
      nerveHits: 0,
      addReflection: (input) => {
        const fields = reflectionFields(input);
        return get().add({ ...fields, minutes: 0, flags: [], limitations: [], sourceIds: [],
          disposition: "lower_consequence_learning_only", updatedAt: Date.now() });
      },
      updateReflection: (id, expectedUpdatedAt, input) => {
        const fields = reflectionFields(input);
        void useJournal.persist.rehydrate();
        const entry = get().entries.find((row) => row.id === id);
        if (!entry?.reflection || (entry.updatedAt ?? entry.at) !== expectedUpdatedAt) return false;
        set({ entries: get().entries.map((row) => row.id === id
          ? { ...row, ...fields, updatedAt: Math.max(Date.now(), expectedUpdatedAt + 1) } : row) });
        return true;
      },
      add: (e) => {
        const id = randomId();
        const nerve = e.flags.some((f) => /nerve|radial|numb/i.test(f)) ? 1 : 0;
        set({
          entries: [{ id, at: Date.now(), ...e, notes: String(e.notes ?? "").slice(0, 400) }, ...get().entries].slice(0, 80),
          nerveHits: get().nerveHits + nerve,
        });
        return id;
      },
      remove: (id) => {
        set({
          entries: get().entries.filter((x) => x.id !== id),
          removedIds: [...get().removedIds, id].slice(-200),
        });
      },
      clear: () =>
        set({
          entries: [],
          // Tombstone what was there, or another tab restores all of it.
          removedIds: [...get().removedIds, ...get().entries.map((x) => x.id)].slice(-200),
          nerveHits: 0,
        }),
      /**
       * Restore is a union, not a replace: an old backup must never delete
       * entries written since it was taken. Every incoming row goes through the
       * same normalizer as a rehydrate, and tombstones from either side win —
       * so restoring a backup cannot bring back something already deleted.
       */
      importEntries: (incoming, incomingRemoved) => {
        const existing = get().entries;
        const existingRemoved = get().removedIds;
        const normalized = incoming
          .map(normalizeJournalEntry)
          .filter((entry): entry is JournalEntry => entry !== null);
        const merged = mergeJournalEntriesById(
          normalized.filter((row) => !existing.some((local) => local.id === row.id)),
          existing,
          incomingRemoved,
          existingRemoved,
        );
        if (!merged) {
          return { added: 0, alreadyPresent: 0, skippedDeleted: 0, notKept: 0, displaced: 0, deletedByFile: 0 };
        }
        // Summarized from the merge result, so the report reflects what the
        // cap actually kept — not what the file intended.
        const summary = summarizeImport(
          merged.entries as readonly { id?: unknown }[],
          normalized,
          existing,
          existingRemoved,
          incomingRemoved,
        );
        const entries = merged.entries as JournalEntry[];
        set({
          entries,
          removedIds: merged.removedIds,
          nerveHits: entries.reduce(
            (count, entry) =>
              count + (entry.flags.some((flag) => /nerve|radial|numb/i.test(flag)) ? 1 : 0),
            0,
          ),
        });
        return summary;
      },
    }),
    {
      name: "knotty-journal",
      storage: journalMergingStorage<JournalState>("knotty-journal"),
      merge: (persisted, current) => {
        const snapshot = (persisted ?? {}) as Partial<JournalState>;
        const stored = Array.isArray(snapshot.entries)
          ? snapshot.entries
              .slice(0, 80)
              .map(normalizeJournalEntry)
              .filter((entry): entry is JournalEntry => entry !== null)
          : [];
        // Rehydrate is a union, like the write path. Taking storage verbatim
        // destroyed an entry that only exists in this tab's memory — exactly
        // the entry whose write was blocked or over quota — the moment another
        // tab saved anything.
        const merged = mergeJournalEntriesById(
          stored,
          current.entries,
          snapshot.removedIds,
          current.removedIds,
        );
        const entries = (merged?.entries as JournalEntry[]) ?? stored;
        return {
          ...current,
          entries,
          removedIds: merged
            ? merged.removedIds
            : Array.isArray(snapshot.removedIds)
              ? snapshot.removedIds.filter((id): id is string => typeof id === "string").slice(-200)
              : current.removedIds,
          nerveHits: entries.reduce(
            (count, entry) => count + (entry.flags.some((flag) => /nerve|radial|numb/i.test(flag)) ? 1 : 0),
            0,
          ),
        };
      },
    },
  ),
);

const PHOTO_DB = "musubi-photos";

export function purgeLegacyStills(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(PHOTO_DB);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not delete legacy stills"));
    request.onblocked = () => reject(new Error("Close other Knotty tabs, then try again."));
  });
}

// The journal was the only persisted store without this, so a report saved in
// one tab was invisible in the other until reload — and the stale tab's next
// write erased it.
syncPersistedAcrossTabs("knotty-journal", () => {
  void useJournal.persist.rehydrate();
});
