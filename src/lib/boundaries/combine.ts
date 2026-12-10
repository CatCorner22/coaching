import type { Rank } from "@/lib/stores/negotiate";

const ORDER: Record<Rank, number> = { no: 0, maybe: 1, yes: 2 };

export function sharedBoundaryRanks(items: readonly { id: string; rank?: Rank; updatedAt?: number }[], answers: Record<"a" | "b", Record<string, Rank | undefined>>, locked: ReadonlySet<string>, fields: Readonly<Record<string, { revision: number }>> = {}) {
  return items.map(({ id, rank, updatedAt }) => {
    const shared = locked.has(id) ? "no" as const : combineRanks(answers.a[id], answers.b[id]);
    const a = fields[`a:answer:${id}`]?.revision ?? 0;
    const b = fields[`b:answer:${id}`]?.revision ?? 0;
    const decisionWins = updatedAt && rank && (updatedAt >= Math.min(a, b) || Math.max(a, b) > Date.now());
    return { id, rank: decisionWins ? combineRanks(rank, shared) : shared };
  });
}

/**
 * The shared answer is the more cautious of the two: both must say yes for a
 * yes, any no is a no, everything else is maybe. An unanswered side counts as no.
 */
export function combineRanks(a: Rank | undefined, b: Rank | undefined): Rank {
  const x = a ?? "no";
  const y = b ?? "no";
  return ORDER[x] <= ORDER[y] ? x : y;
}

/** True when the two partners gave different answers (worth talking about). */
export function needsTalk(a: Rank | undefined, b: Rank | undefined): boolean {
  return (a ?? "no") !== (b ?? "no");
}
