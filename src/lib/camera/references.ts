export function selectedReferenceFrames(capture: {
  jpegs: readonly string[]; frameLabels: readonly string[]; preview: string;
}): { src: string; label: string }[] {
  const frames = capture.jpegs.length ? capture.jpegs : capture.preview ? [capture.preview] : [];
  return frames.map((src, index) => ({ src, label: capture.frameLabels[index] ?? `Still ${index + 1}` }));
}
