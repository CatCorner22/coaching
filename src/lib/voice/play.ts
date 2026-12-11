import { applyCoachBrowserVoice, loadCoachBrowserVoices } from "@/lib/voice/coach-profile";

let playbackGeneration = 0;
export function stopCoachVoice() {
  playbackGeneration += 1;
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
export function clearCoachVoiceCache() {
  stopCoachVoice();
}

export async function playCoachVoice(
  text: string,
  _enabled = false,
  options?: { reviewed?: boolean },
) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  stopCoachVoice();
  const generation = playbackGeneration;
  let line = text.trim();
  if (!options?.reviewed) {
    const { scrubBannedAnswer, textIsBanned } = await import("@/lib/ml/audit");
    if (generation !== playbackGeneration) return;
    if (textIsBanned(text)) line = scrubBannedAnswer(text);
  }
  if (!line) return;
  const voices = await loadCoachBrowserVoices();
  if (generation !== playbackGeneration) return;
  if (!voices.length) return;
  const utterance = new SpeechSynthesisUtterance(line);
  applyCoachBrowserVoice(utterance, voices);
  window.speechSynthesis.speak(utterance);
}
