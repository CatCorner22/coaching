import assert from "node:assert/strict";
import test from "node:test";
import { coachVoiceCacheKey, coachVoiceLabel, pickCoachBrowserVoice } from "./coach-profile";

test("coach voice label always describes device speech", () => {
  assert.equal(coachVoiceLabel(false), "Listen · device voice");
  assert.equal(coachVoiceLabel(true), "Listen · device voice");
});

test("coach voice cache key describes browser speech", () => {
  assert.match(coachVoiceCacheKey("hello"), /^browser:hello$/);
});

test("pickCoachBrowserVoice prefers english female voices", () => {
  const voices = [
    { name: "Alex", lang: "en-US", default: false },
    { name: "Samantha", lang: "en-US", default: true },
    { name: "Thomas", lang: "fr-FR", default: false },
  ] as SpeechSynthesisVoice[];
  assert.equal(pickCoachBrowserVoice(voices)?.name, "Samantha");
});

test("installed local voices beat remote voices; any voice and no-voice fallback", () => {
  const remote = { name: "Samantha", lang: "en-US", localService: false } as SpeechSynthesisVoice;
  const local = { name: "Alex", lang: "en-US", localService: true } as SpeechSynthesisVoice;
  assert.equal(pickCoachBrowserVoice([remote, local]), local);
  assert.equal(pickCoachBrowserVoice([remote]), remote);
  assert.equal(pickCoachBrowserVoice([]), null);
});
