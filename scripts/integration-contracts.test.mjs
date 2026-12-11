import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("mobile More reflects the current section independently of its open state", () => {
  const source = read("src/components/app-shell.tsx");
  assert.match(source, /const moreActive = MORE\.some\(\(item\) => isActive\(pathname, item\.to\)\)/);
  assert.match(source, /aria-current=\{moreActive \? "page" : undefined\}/);
  assert.match(source, /moreOpen \|\| moreActive \? "text-fg" : "text-muted"/);
});

test("Boundaries sheet selectors are ordinary toggle buttons, not incomplete ARIA tabs", () => {
  const source = read("src/routes/boundaries.tsx");
  assert.match(source, /role="group" aria-label="Whose answers"/);
  assert.match(source, /aria-pressed=\{tab === t\}/);
  assert.doesNotMatch(source, /role="tab(?:list)?"|aria-selected/);
});

test("unknown catalog slugs throw notFound before rendering and retain recovery", () => {
  for (const [kind, destination] of [["tie", "/library"], ["knot", "/knots"], ["article", "/knowledge"]]) {
    const source = read(`src/routes/${kind}.$slug.tsx`);
    assert.match(source, /beforeLoad:[\s\S]*throw notFound\(\)/);
    assert.match(source, /notFoundComponent:[\s\S]*<h1[^>]*>[^<]*not found<\/h1>/);
    assert.ok(source.includes(`to="${destination}"`));
  }
});

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `could not isolate ${start}`);
  return source.slice(from, to);
}

test("camera capability preflight stays passive and cannot certify a device or scene", () => {
  const camera = read("src/components/camera-capture.tsx");
  const preflight = between(
    camera,
    "async function checkBrowserCapabilities()",
    "function clearRecordTimer()",
  );
  assert.match(preflight, /inspectCameraCapabilities\(/);
  assert.doesNotMatch(preflight, /getUserMedia|enumerateDevices|openRopeCamera|startLive/);
  assert.match(camera, /Check browser capabilities — camera stays off/);
  assert.match(camera, /role="status"/);
  assert.match(camera, /aria-live="polite"/);
  assert.match(camera, /aria-atomic="true"/);
  assert.match(camera, /<details/);
  // A UX pass deleted these two caveats together with the assertions that
  // pinned them, so the suite stayed green while the preflight started reading
  // as a device check. The collapsible presentation is fine; the facts are not
  // optional.
  assert.match(camera, /not\s+device certification or safety\s+clearance/i);
  assert.match(camera, /decoding is\s+tested only after you select a file/i);
  assert.match(camera, /recording is\s+tested only when recording starts/i);
  assert.match(
    camera,
    /onClick=\{\(\) => void checkBrowserCapabilities\(\)\}[\s\S]{0,160}disabled=\{disabled\}[\s\S]{0,160}aria-disabled=\{disabled \|\| checkingCapabilities\}/,
  );
  assert.match(camera, /capabilityRequestRef\.current \+= 1/);
  assert.match(camera, /request === capabilityRequestRef\.current/);
  assert.match(camera, /aria-label="Live camera preview;/);
  assert.match(camera, /aria-label="Recording in progress"/);
  assert.match(camera, /aria-pressed=\{torch\}/);
  assert.match(camera, /scoreLivePreview/);
  assert.match(camera, /BURST_FRAME_COUNT/);
  assert.match(camera, /bestFrameIndices/);
});

test("route registration and the preview bridge keep heavy knowledge and schema graphs lazy", () => {
  const nerves = read("src/routes/nerves.tsx");
  assert.doesNotMatch(nerves, /from "@\/lib\/kb"/);
  assert.match(nerves, /from "@\/lib\/kb\/nerves"/);
  assert.match(nerves, /from "@\/lib\/kb\/ties"/);

  const bridge = read("src/lib/preview-host-bridge.ts");
  assert.doesNotMatch(bridge, /from "zod"/);
  assert.match(bridge, /parsePreviewHostMessage\(event\.data\)/);
});

test("studio burst waits for distinct frames, matches digital zoom, and does not double-fire Space", () => {
  const camera = read("src/components/camera-capture.tsx");
  assert.match(camera, /waitForNextVideoFrame\(v\)/);
  assert.match(
    camera,
    /processMediaFrame\(v, 1600, 240, 0\.82, null, digitalZoom, v\.videoWidth \/ v\.videoHeight\)/,
  );
  const timer = between(
    camera,
    "async function snapWithOptionalTimer()",
    "async function changeZoom",
  );
  assert.match(timer, /request !== cameraRequestRef\.current/);
  assert.match(timer, /setBusyState\(true\)/);
  const zoom = between(camera, "async function changeZoom", "snapWithOptionalTimerRef.current");
  assert.match(zoom, /await applyZoom\(stream, next\)/);
  assert.match(zoom, /if \(!ok\)/);
  assert.match(
    camera,
    /window\.addEventListener\("keydown", onKey\);[\s\S]*?\}, \[live, disabled\]\);/,
  );
  // Merged form of the two parallel scoping fixes (#32's Space-only button
  // check, #33's multi-target bail): one bail covers Space AND R, over the
  // union of interactive targets. Pin the union so neither half regresses.
  assert.match(
    camera,
    /closest\(\s*\n?\s*"button, a, input, textarea, select, summary, label, \[role='button'\], \[role='slider'\], \[contenteditable\]",?\s*\n?\s*\)/,
  );
  // Ctrl/Cmd+R must stay a refresh and Shift+Space a scroll, not a capture.
  assert.match(
    camera,
    /event\.ctrlKey \|\| event\.metaKey \|\| event\.altKey \|\| \(event\.shiftKey && event\.code === "Space"\)/,
  );
});

test("a cancelled photo import cannot commit after its decoder resolves", () => {
  const camera = read("src/components/camera-capture.tsx");
  const photoImport = between(
    camera,
    "const { jpeg, imageData, detailData } = await processMediaFrame(file",
    "} catch (e) {",
  );
  assert.match(
    photoImport,
    /signal\.throwIfAborted\(\);[\s\S]*?!ownsMediaOperation\(operation\.id\)[\s\S]*?signal\.throwIfAborted\(\);[\s\S]*?!ownsMediaOperation\(operation\.id\)[\s\S]*?await emitFromMedia\("photo"/,
  );
});

test("guided review respects per-step and lesson limits", () => {
  const studio = read("src/routes/studio.tsx");
  assert.match(studio, /practiceLessonBlocked\(\{ tie, knot, stepIndex, items \}\)/);
  assert.match(read("src/lib/studio/practice.ts"), /missingTieLimits\(tie\.slug, items\)/);
  assert.match(studio, /blocked=\{blocked\}/);
  const review = read("src/components/guided-step-review.tsx");
  assert.match(review, /!blocked \|\| q\.kind === "body"/);
  assert.match(review, /disabled=\{!complete \|\| blocked/);
});

test("instructor-only entries cannot route into Studio", () => {
  const tie = read("src/routes/tie.$slug.tsx");
  assert.match(tie, /tie\.minutes\[1\] === 0[\s\S]*?Studio unavailable/);
  assert.doesNotMatch(tie, /Coach this in the studio/);

  const plan = read("src/routes/plan.tsx");
  assert.match(plan, /firstTie\.minutes\[1\] > 0/);
  assert.match(plan, /Instructor route · Studio unavailable/);

  const studio = read("src/routes/studio.tsx");
  assert.match(studio, /practiceLessonBlocked/);
  assert.match(read("src/lib/studio/practice.ts"), /tieShape\(tie\) === "instructor"/);
  assert.match(studio, /TIES\.filter\(\(t\) => tieShape\(t\) !== "instructor"\)/);
});

test("a rejected file import cannot destroy the pending clip-still selection", () => {
  const camera = read("src/components/camera-capture.tsx");
  const onFile = between(camera, "async function onFile(file: File", "async function toggleTorch");
  // Validation must complete before the pending selection is cleared, else an
  // unsupported or oversized pick discards stills only a re-recording restores.
  assert.match(
    onFile,
    /validateMediaFile\(file, actualKind\);[\s\S]*?await validateMediaSignature\([\s\S]*?setVideoFrames\(\[\]\)/,
  );
  assert.doesNotMatch(
    between(onFile, "async function onFile", "validateMediaFile("),
    /setVideoFrames\(\[\]\)/,
  );
});

test("file-kind recovery works in both directions", () => {
  const camera = read("src/components/camera-capture.tsx");
  assert.match(
    camera,
    /file\.type\.startsWith\("video\/"\)[\s\S]{0,120}file\.type\.startsWith\("image\/"\)/,
  );
});

test("torch toggling is single-flight because setTorch tears down the stream itself", () => {
  const camera = read("src/components/camera-capture.tsx");
  const toggle = between(camera, "async function toggleTorch()", "return (");
  assert.match(toggle, /if \(torchBusyRef\.current\) return;/);
  assert.match(toggle, /torchBusyRef\.current = true;/);
  assert.match(toggle, /finally \{[\s\S]*?torchBusyRef\.current = false;/);
});

test("the recorder budget and the import cap share one constant", () => {
  const stream = read("src/lib/camera/stream.ts");
  const camera = read("src/components/camera-capture.tsx");
  assert.match(stream, /const maxBytes = MAX_VIDEO_BYTES;/);
  assert.doesNotMatch(stream, /100 \* 1024 \* 1024/);
  assert.doesNotMatch(camera, /100 \* 1024 \* 1024/);
  assert.match(camera, /file\.size > MAX_VIDEO_BYTES/);
});

test("starting a new batch only claims a discard when work existed", () => {
  const camera = read("src/components/camera-capture.tsx");
  const startNew = between(camera, "function startNewBatch()", "function confirmedAtForBatch");
  assert.match(startNew, /onDiscard\(\)/);
  assert.match(startNew, /armBatchPermissions\(\)/);
});

test("every test file on disk is registered in an npm test script", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const pkg = JSON.parse(read("package.json"));
  // Platform-owned chrome that this app must not modify. Its injector resolves
  // src/lib/og/site.json from process.cwd(), so 8 of its 47 cases assert
  // template defaults and fail from the repo root. Excluded deliberately, not
  // by omission; every app-owned test file must still be registered.
  const PLATFORM_OWNED = ["scripts/grok-pwa-plugin.test.mjs"];
  const registered = [
    pkg.scripts["test:scripts"],
    pkg.scripts["test:typed-core"],
    pkg.scripts["test:stores"],
  ].join(" ");

  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const full = `${dir}/${entry}`;
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.test\.(mjs|ts)$/.test(entry)) found.push(full.replace(/^\.\//, ""));
    }
  };
  walk("scripts");
  walk("src");

  const missing = found
    .filter((file) => !PLATFORM_OWNED.includes(file))
    .filter((file) => !registered.includes(file));
  assert.deepEqual(
    missing,
    [],
    `these test files exist but no npm script runs them: ${missing.join(", ")}`,
  );
});

test("the backgrounding hint tracks a real in-flight import, not any past one", () => {
  const camera = read("src/components/camera-capture.tsx");
  // The controller ref is never nulled, so testing it for null reported "in
  // flight" forever after the first import and every later app switch claimed
  // work had been lost.
  assert.match(camera, /const mediaOperationActiveRef = useRef\(false\)/);
  assert.match(camera, /const hadMediaOperation = mediaOperationActiveRef\.current;/);
  assert.doesNotMatch(camera, /hadMediaOperation = mediaOperationRef\.current !== null/);
  // Set when an operation starts, cleared when it settles and at every abort.
  assert.match(
    camera,
    /mediaOperationRef\.current = controller;\s*\n\s*mediaOperationActiveRef\.current = true;/,
  );
  const aborts = camera.match(/mediaOperationRef\.current\?\.abort\(\);/g) ?? [];
  const clears = camera.match(/mediaOperationActiveRef\.current = false;/g) ?? [];
  assert.ok(
    clears.length >= aborts.length,
    `every abort site must clear the in-flight flag (${aborts.length} aborts, ${clears.length} clears)`,
  );
});

test("the clip-still commit cannot fire while a file import is validating", () => {
  const camera = read("src/components/camera-capture.tsx");
  // Validation now precedes clearing the pending stills, which leaves the
  // panel on screen during the read; the commit must be disabled in that
  // window or a tap commits stale stills and drops the chosen photo.
  assert.match(
    camera,
    /!selectedFrames\.length \|\| busy \|\| recording \|\| disabled \|\| !permissionsReady/,
  );
});

test("destructive confirmation cannot be satisfied by a double-tap", () => {
  const confirm = read("src/components/confirm-button.tsx");
  // A double-click/double-tap otherwise satisfies both presses at once, which
  // is the exact accidental input the guard exists to stop.
  assert.match(confirm, /export const MIN_CONFIRM_DWELL_MS = \d+;/);
  assert.match(confirm, /armedAt\.current = Date\.now\(\);/);
  assert.match(confirm, /Date\.now\(\) - armedAt\.current < MIN_CONFIRM_DWELL_MS/);
});

test("the mobile More sheet is keyboard operable and the sidebar cannot clip its tail", () => {
  const shell = read("src/components/app-shell.tsx");
  // The sheet's markup precedes its trigger, so without this focus walks past
  // it and out of the page; it is the only route to 13 destinations on a phone.
  assert.match(shell, /moreSheetRef\.current\?\.querySelector\("a"\)\?\.focus\(\)/);
  assert.match(shell, /event\.key !== "Escape"/);
  assert.match(shell, /moreButtonRef\.current\?\.focus\(\)/);
  // At 1280x800 the fixed sidebar clipped Rope calc, Emergency and Settings
  // below the viewport, and Settings holds the privacy controls.
  assert.match(shell, /aria-label="Main"[\s\S]{0,120}min-h-0[\s\S]{0,40}overflow-y-auto/);
});

test("an urgent search disposition reaches the screen without a second tap", () => {
  const page = read("src/routes/knowledge.tsx");
  // The action used to render only inside the submitted answer, so typing "she
  // cant breathe" reordered the result links and showed nothing else until the
  // user also pressed Find entries. Routing the query and then hiding the
  // result behind another tap is the failure the routing exists to prevent.
  // The banner must be gated on the disposition alone, never on `answer`.
  const banner = page.match(/\{actionFirst && \([\s\S]*?\n {6}\)\}/);
  assert.ok(banner, "the action banner is not rendered from actionFirst alone");
  assert.match(banner[0], /role="alert"/);
  assert.match(banner[0], /aria-live="assertive"/);
  assert.match(banner[0], /\{disposition\.action\}/);
  assert.match(banner[0], /disposition\.emergencyHref/);
  assert.doesNotMatch(banner[0], /\banswer\b/);
  // knowledgeAnswer prefixes the same action text; the submitted answer must
  // drop it rather than print it twice.
  assert.match(page, /answer\.startsWith\(disposition\.action\)/);
});

test("check-in answers stay on screen at a narrow layout viewport", () => {
  const checkin = read("src/routes/checkin.tsx");
  // Buttons are whitespace-nowrap by default and these answer rows did not
  // wrap, so the concern answer — always the longer, second one — ran off the
  // edge: 7% clipped at 320px (a WCAG 1.4.10 reflow failure) and 88% hidden at
  // 195px, which is a 390px phone at 200% zoom. The all-clear answer was always
  // the one fully reachable, which is the wrong bias for a safety questionnaire.
  // The action row in the same file already used flex-wrap, so this was an
  // inconsistency rather than a decision.
  assert.equal(
    (checkin.match(/className="mt-2 flex gap-2"/g) ?? []).length,
    0,
    "an answer row is missing flex-wrap",
  );
  assert.ok(
    (checkin.match(/className="mt-2 flex flex-wrap gap-2"/g) ?? []).length >= 2,
    "both answer rows must wrap",
  );
  // Sentence-length labels must be allowed to wrap rather than overflow.
  assert.match(checkin, /className="h-auto whitespace-normal py-2 text-left"/);
});

test("the emergency card stays offered when the account boundary blocks the app", () => {
  const provider = read("src/lib/auth/provider.tsx");
  // /emergency already bypasses this gate, but neither the failure screen nor
  // the waiting screen said so: a transient session or network failure replaced
  // the whole app and left "Retry secure erase" as the only way forward, and a
  // hung check left a status line and nothing else.
  assert.match(provider, /state\.location\.pathname === "\/emergency"/);
  const failure = between(provider, "function AccountBoundaryFailure", "\n}\n");
  assert.match(failure, /href="\/emergency"/);
  const status = between(provider, "function AccountBoundaryStatus", "\n}\n");
  assert.match(status, /href="\/emergency"/);
  // Plain anchors, not router Links: the router is not necessarily usable here.
  assert.doesNotMatch(failure, /<Link/);
  assert.doesNotMatch(status, /<Link/);
});

test("camera preflight waits for Step inside, not the account-boundary main", () => {
  const smoke = read("scripts/camera-preflight-smoke.mjs");
  assert.doesNotMatch(smoke, /page\.locator\("main"\)\.waitFor/);
  assert.match(smoke, /Open live camera/);
  assert.match(smoke, /account-boundary gate also renders a <main>/);
});

test("the elapsed direct-check reminder is announced, not just drawn", () => {
  const studio = read("src/routes/studio.tsx");
  assert.match(studio, /role="status" aria-live="polite"/);
  assert.match(studio, /session\.lastCheckAt \?\? session\.startedAt/);
  assert.match(studio, /session\.checked\(\)/);
});

test("the media upload scope is an operator setting with a conservative default", () => {
  const scopeModule = read("src/lib/media-scope.ts");
  // A deployment that never sets it must get the tightest setting: an operator
  // who has not read the provider's policy has not agreed to anything.
  assert.match(scopeModule, /DEFAULT_MEDIA_UPLOAD_SCOPE: MediaUploadScope = "non_explicit"/);
  // Read from the build flag carrier, not from user-editable app state — this
  // is a question about the provider's policy, not about any one batch.
  assert.match(scopeModule, /import\.meta\.env\?\.VITE_MEDIA_UPLOAD_SCOPE/);
  assert.match(scopeModule, /process\?\.env\?\.VITE_MEDIA_UPLOAD_SCOPE/);

  const search = read("src/lib/kb/search.ts");
  // Only the nudity term list is gated on the scope. Sexual activity, and the
  // age and consent guards, must not consult it at all.
  assert.match(
    search,
    /const explicitMedia = sexualActivityMedia \|\| \(nudityMedia && !allowsAdultNudity\(scope\)\)/,
  );
  const ageGuard = between(search, "const ambiguousAgeMedia =", "const explicitScanText");
  assert.doesNotMatch(ageGuard, /scope|allowsAdultNudity/);
  const consentGuard = between(search, "const secretOrCoercedRecording =", "const mediaContext");
  assert.doesNotMatch(consentGuard, /scope|allowsAdultNudity/);

});

test("practice cameras stay local and require the negotiated photos yes", () => {
  for (const path of ["src/routes/studio.tsx", "src/components/learn/academy-observe-panel.tsx"]) {
    const source = read(path);
    assert.doesNotMatch(source, /analyzeRope|fetch\(/);
    assert.match(source, /i\.id === "photos" && i\.rank === "yes"/);
    assert.match(source, /CameraCapture[^>]*disabled=/);
  }
  assert.match(read("src/routes/studio.tsx"), /\[settings\.safeword, settings\.yellowWord, "red", "yellow"\]/);
});

test("the consent gate describes optional local-only camera use", () => {
  const gate = read("src/components/consent-gate.tsx");
  assert.match(gate, /Camera use is optional/);
  assert.match(gate, /never sent for model analysis/);
  assert.doesNotMatch(gate, /Studio Analyze|cloud analysis|xAI/);
});

test("tie page gates guided steps behind negotiated limits; auto-voice survives re-renders", () => {
  const tiePage = read("src/routes/tie.$slug.tsx");
  // README: a guided tie "stays blocked — in Studio and on the tie page —
  // until that limit is set to yes". tieLimitIds' docstring promised this
  // call site from the start; the page had never wired it in, so the karada
  // taught in full with torso at no.
  assert.match(tiePage, /shape === "guided" \? missingTieLimits\(slug, negotiationItems\) : \[\]/);
  // Blocked state withholds the steps AND the coach panel (practice cam).
  assert.match(tiePage, /\{limitsAgreed && </);
  assert.match(tiePage, /!limitsAgreed \? null :/);
  // The blocked card routes to the fix rather than just refusing.
  assert.match(tiePage, /to="\/negotiate"/);

  // Auto-read narration keys on real transitions (step, voice, toggle) — not
  // on the identity of a step object rebuilt every render, which ran the
  // cleanup on the first re-render and stopped the voice mid-sentence with
  // no restart.
  const voice = read("src/components/learn/use-academy-voice.ts");
  assert.match(voice, /\}, \[enabled, narrationKey, cloudVoice\]\);/);
  assert.doesNotMatch(voice, /\}, \[enabled, input, cloudVoice\]\);/);

  // Stem x follows the same fraction-or-raw convention as the y axes: the
  // stem drill authors x: 0.5 meaning centred, which used to draw at the
  // figure's far-left edge.
  const figure = read("src/components/rope-figure.tsx");
  assert.match(figure, /rawX < 2 \? rawX \* \(floor \? 400 : 200\) : rawX/);
});

test("device speech preserves reviewed authored narration and cancels stale playback", () => {
  const play = read("src/lib/voice/play.ts");
  assert.match(play, /if \(!options\?\.reviewed\)/);
  assert.match(play, /textIsBanned\(text\)\) line = scrubBannedAnswer\(text\)/);
  assert.match(play, /generation !== playbackGeneration/);
  assert.doesNotMatch(play, /speakCoach|fetch\(|new Audio/);
  for (const path of ["src/routes/tie.$slug.tsx", "src/routes/knot.$slug.tsx"]) {
    assert.match(read(path), /\{ reviewed: true \}/);
  }
});

test("every persisted store has crash-safe storage and consent survives stale tabs", () => {
  // learn-progress was the one store on zustand's default storage, so a
  // quota-exhausted save threw out of markStepComplete/setLast and crashed
  // the lesson route without ever reaching the persist-failure banner.
  const learn = read("src/lib/stores/learn-progress.ts");
  assert.match(learn, /storage: safeJsonStorage<LearnProgressState>\(\)/);

  // The consent-bearing settings flags move as one stamped unit through a
  // write-merge, like negotiation ranks and journal entries already do.
  const settings = read("src/lib/stores/settings.ts");
  assert.match(
    settings,
    /storage: settingsConsentMergingStorage<SettingsState>\("knotty-settings"\)/,
  );
  assert.match(settings, /consentStamp: nextConsentStamp\(s\)/);
  const persist = read("src/lib/stores/persist.ts");
  assert.match(persist, /export function settingsConsentMergingStorage/);
});

test("go-live hardening holds: preload, sw deadline, safe ids, pool guard, lesson honesty", () => {
  // Offline resilience: chunks preload while the network is up, the
  // emergency route is resident before it is needed, and the worker's
  // network-first attempt is bounded so a stalled network cannot withhold
  // the cached card.
  assert.match(read("src/router.tsx"), /defaultPreload: "intent"/);
  assert.match(read("src/components/app-shell.tsx"), /preloadRoute\(\{ to: "\/emergency" \}\)/);
  for (const to of ["/checkin", "/aftercare", "/nerves", "/safety", "/studio", "/rig"]) {
    assert.ok(read("src/components/app-shell.tsx").includes(`"${to}"`));
  }
  assert.match(read("src/components/app-shell.tsx"), /useCheckIn\.getState\(\)\.logs\.length\) event\.preventDefault\(\)/);
  assert.match(read("src/components/app-shell.tsx"), /addEventListener\("vite:preloadError", preserveCheckIns\)/);
  const sw = read("public/sw.js");
  assert.match(sw, /fetchWithDeadline\(request, 3000\)/);
  assert.match(sw, /refillPrecacheIfMissing/);
  assert.match(sw, /refreshPrecache/);

  // Ops: an idle pooled client error is logged, not a process crash.
  assert.match(read("src/lib/db.ts"), /pool\.on\("error"/);

  // Insecure contexts (http LAN dev) mint ids through the fallback helper.
  for (const path of [
    "src/components/camera-capture.tsx",
    "src/lib/stores/negotiate.ts",
    "src/lib/stores/checkin.ts",
    "src/lib/stores/journal.ts",
    "src/lib/auth/client.ts",
  ]) {
    assert.doesNotMatch(read(path), /crypto\.randomUUID/, path);
  }

  // Lesson honesty and safety UX.
  assert.match(read("src/components/learn/academy-coach-panel.tsx"), /nyxPoseProp !== undefined/);
  assert.match(read("src/routes/tie.$slug.tsx"), /mustConfirm && i > current \? current : i/);
  assert.match(
    read("src/components/camera-capture.tsx"),
    /if \(busyEpochRef\.current === epoch\) setBusyState\(false\);/,
  );
  assert.match(read("src/lib/voice/play.ts"), /if \(generation !== playbackGeneration\) return;/);
});

test("mobile navigation's accessible name includes its visible Guides label", () => {
  assert.match(read("src/components/app-shell.tsx"), /aria-label=\{item\.to === "\/knowledge" \? "Guides, knowledge base" : item\.label\}/);
});

test("Studio disarms browser recognition on stop and before reset", () => {
  const studio = read("src/routes/studio.tsx");
  assert.match(studio, /if \(session\.stopped\) setMicArmed\(false\);\s*\}, \[session\.stopped\]\)/);
  assert.match(studio, /setMicArmed\(false\);\s*session\.reset\(\)/);
  assert.match(studio, /session\.reset\(\);\s*setChosenStep\(0\)/);
});

test("review round: narration keys on lesson identity, shared voice loads survive, imports outstamp", () => {
  const voice = read("src/components/learn/use-academy-voice.ts");
  // Lesson navigation at the same step index must restart narration — the
  // route component is reused, so a bare stepIndex key missed it.
  assert.match(voice, /\}, \[enabled, narrationKey, cloudVoice\]\);/);
  assert.match(
    voice,
    /`\$\{lessonKey\}:\$\{input\.stepIndex\}\/\$\{input\.totalSteps\}:\$\{input\.title\}`/,
  );
  // The slug must actually reach the hook: one-step instructor routes share
  // an identical step title, so a content-only key missed lesson changes.
  assert.match(
    read("src/components/learn/academy-coach-panel.tsx"),
    /lessonKey=\{tieSlug \?\? knotSlug \?\? ""\}/,
  );

  // Imported negotiation decisions carry import-time stamps so the write
  // merger and a reload cannot silently reverse the import.
  const sync = read("src/lib/app-sync.ts");
  assert.match(sync, /nextNegotiationStamp\(existingStamps\)/);
  assert.match(sync, /updatedAt: importStamp \+ index,/);
});
