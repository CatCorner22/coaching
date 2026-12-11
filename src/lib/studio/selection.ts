type Lesson = { kind: "tie" | "knot"; slug: string; step: number };

export function initialStudioSelection(
  search: { tie?: string; step?: number },
  session: { tieSlug?: string; knotSlug?: string; stepIndex: number },
  last?: Lesson,
): { selection: string; step: number } {
  if (search.tie) return { selection: `tie:${search.tie}`, step: search.step ?? 0 };
  if (session.tieSlug) return { selection: `tie:${session.tieSlug}`, step: search.step ?? session.stepIndex };
  if (session.knotSlug) return { selection: `knot:${session.knotSlug}`, step: search.step ?? session.stepIndex };
  if (last) return { selection: `${last.kind}:${last.slug}`, step: search.step ?? last.step };
  return { selection: "knot:somerville-bowline", step: search.step ?? 0 };
}
