import type { Knot, Tie } from "@/lib/kb/types";
import { tieShape } from "@/lib/kb/tie-factories";
import type { NegItem } from "@/lib/stores/negotiate";
import { missingStepLimits, missingTieLimits } from "./negotiation";

export function instructorKnot(knot: Knot): boolean {
  return knot.steps.some((step) => /^instructor[- ]only\b/i.test(step.title));
}

export function practiceLessonWithheld({ tie, knot, items }: {
  tie?: Tie; knot?: Knot; items: readonly NegItem[];
}): boolean {
  if (tie) return tieShape(tie) === "instructor" || missingTieLimits(tie.slug, items).length > 0;
  return !knot || instructorKnot(knot);
}

export function practiceLessonBlocked({ tie, knot, stepIndex, items }: {
  tie?: Tie; knot?: Knot; stepIndex: number; items: readonly NegItem[];
}): boolean {
  const step = (tie ?? knot)?.steps[stepIndex];
  return !step || practiceLessonWithheld({ tie, knot, items }) ||
    Boolean(tie && missingStepLimits(tie.steps[stepIndex], items).length > 0);
}
