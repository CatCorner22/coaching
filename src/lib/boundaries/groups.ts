const TOPICS = [
  ["Foundations & permission", ["photos", "voice", "cuffs", "torso"]],
  ["Other rope areas", ["arms", "legs", "gote", "crotch", "predicament"]],
  ["Positions & equipment", ["cross", "swing", "pole", "bench", "machine", "toys"]],
  ["Marks & impact", ["marks", "impact", "spanking", "implements"]],
  ["Sensation & coverings", ["wax", "clamps", "blindfold", "hood", "gag", "electrical"]],
  ["Language & roles", ["degradation", "roleplay", "objectify", "cnc", "discipline"]],
  ["Intimacy", ["denial", "chastity", "anal"]],
  ["Privacy & substances", ["substances", "face", "public"]],
  ["Fixed app boundaries", ["neck", "breath", "suspension", "alone"]],
] as const;

export function groupBoundaryItems<T extends { id: string }>(items: readonly T[]) {
  const assigned = new Set<string>(TOPICS.flatMap(([, ids]) => [...ids]));
  const groups: { title: string; items: T[] }[] = TOPICS.map(([title, ids]) => ({ title, items: items.filter((item) => (ids as readonly string[]).includes(item.id)) })).filter((group) => group.items.length > 0);
  const custom = items.filter((item) => !assigned.has(item.id));
  for (let i = 0; i < custom.length; i += 5) groups.push({ title: "Your added topics", items: custom.slice(i, i + 5) });
  return groups;
}
