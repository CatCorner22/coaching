import { create } from "zustand";
import { persist } from "zustand/middleware";
import { randomId } from "@/lib/random-id";
import { useSession } from "./session";
import { persistFailureFor, safeJsonStorage, syncPersistedAcrossTabs } from "./persist";

export const TONIGHT_STAGES = ["Plan", "Negotiate", "Practice", "Aftercare", "Reflect"] as const;
export type TonightStage = typeof TONIGHT_STAGES[number];
export type Tonight = { id: string; stage: TonightStage; tieSlug?: string; startedAt: number; updatedAt: number; completedAt?: number };

export function normalizeTonight(value: unknown): Tonight | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Tonight>;
  if (typeof row.id !== "string" || !row.id || !TONIGHT_STAGES.includes(row.stage as TonightStage) ||
    typeof row.startedAt !== "number" || !Number.isFinite(row.startedAt) || row.startedAt <= 0 ||
    typeof row.updatedAt !== "number" || !Number.isFinite(row.updatedAt)) return null;
  return { id: row.id.slice(0, 100), stage: row.stage!, startedAt: row.startedAt, updatedAt: row.updatedAt,
    tieSlug: typeof row.tieSlug === "string" ? row.tieSlug.slice(0, 100) : undefined,
    completedAt: typeof row.completedAt === "number" && Number.isFinite(row.completedAt) ? row.completedAt : undefined };
}

type TonightState = {
  tonight: Tonight | null;
  begin: () => void;
  advance: (stage: TonightStage, tieSlug?: string | null) => void;
  finish: (id: string) => void;
};

function freshTonight(): Tonight {
  const now = Date.now();
  return { id: randomId(), stage: "Plan", startedAt: now, updatedAt: now };
}

export const useTonight = create<TonightState>()(persist((set, get) => ({
  tonight: null,
  begin: () => {
    if (!useSession.getState().stopped) void useSession.persist.rehydrate();
    useSession.getState().clearClock();
    set({ tonight: freshTonight() });
  },
  advance: (stage, tieSlug) => {
    void useTonight.persist.rehydrate();
    const current = get().tonight ?? freshTonight();
    set({ tonight: { ...current, stage,
      completedAt: stage === "Reflect" ? current.completedAt : undefined,
      tieSlug: tieSlug === undefined ? current.tieSlug : tieSlug?.slice(0, 100) || undefined,
      updatedAt: Math.max(Date.now(), current.updatedAt + 1) } });
  },
  finish: (id) => {
    void useTonight.persist.rehydrate();
    const current = get().tonight;
    if (!current || current.id !== id || current.stage !== "Reflect") return;
    const now = Math.max(Date.now(), current.updatedAt + 1);
    set({ tonight: { ...current, stage: "Reflect", completedAt: now, updatedAt: now } });
  },
}), {
  name: "knotty-tonight", storage: safeJsonStorage<TonightState>(),
  merge: (persisted, current) => {
    if (persisted == null) return current;
    const saved = normalizeTonight((persisted as Partial<TonightState>).tonight);
    const live = current.tonight;
    const keepLive = live && (saved ? live.updatedAt > saved.updatedAt : persistFailureFor("knotty-tonight"));
    return { ...current, tonight: keepLive ? live : saved };
  },
}));

syncPersistedAcrossTabs("knotty-tonight", () => { void useTonight.persist.rehydrate(); });
