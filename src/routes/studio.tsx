import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CameraCapture, type CaptureResult } from "@/components/camera-capture";
import { ClockRing, RopeFigure } from "@/components/rope-figure";
import { WrapOverlay } from "@/components/wrap-overlay";
import { CoachPanel } from "@/components/coach-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { analyzeRope } from "@/lib/ai/analyze";
import {
  analyzeErrorMessage,
  analyzeThrownBeforeDispatch,
  analyzeThrownMessage,
} from "@/lib/ai/analyze-errors";
import { aiVisionAvailability, type AiVisionAvailability } from "@/lib/ai/availability";
import { providerFailureMessage } from "@/lib/ai/provider-failure";
import { captureReadinessForAnalyze } from "@/lib/camera/capture-readiness";
import { authEnabled } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { DUNGEON, TIES, getTie } from "@/lib/kb";
import { fuseCoach } from "@/lib/ml/fuse";
import type { CoachReport } from "@/lib/ml/types";
import { useJournal } from "@/lib/stores/journal";
import { useNegotiate } from "@/lib/stores/negotiate";
import { useSession } from "@/lib/stores/session";
import { useSettings } from "@/lib/stores/settings";
import {
  buildStudioNegotiationPolicy,
  missingFurnitureLimits,
  missingStepLimits,
  missingTieLimits,
  policyRestrictionIncreased,
  studioPolicySignature,
} from "@/lib/studio/negotiation";
import { MAX_HARD_NO_LENGTH } from "@/lib/negotiation-bounds";
import { listenForWords } from "@/lib/voice/listen";
import { playCoachVoice, stopCoachVoice } from "@/lib/voice/play";
import { DIRECT_CHECK_REMINDER } from "@/lib/voice/reviewed-lines";
import { buildDeterministic } from "@/lib/ml/predict";
import {
  buildObservationReport,
  type ModelStatus,
  type ObservationReport,
  type TriageState,
} from "@/lib/observation/report";

export const Route = createFileRoute("/studio")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { tie?: string; step?: number } => ({
    tie: typeof s.tie === "string" && s.tie.length > 0 ? s.tie : undefined,
    step:
      typeof s.step === "number" && Number.isFinite(s.step) && s.step >= 0
        ? Math.floor(s.step)
        : typeof s.step === "string" && /^\d+$/.test(s.step)
          ? Number.parseInt(s.step, 10)
          : undefined,
  }),
  component: StudioPage,
});

function StudioPage() {
  const search = Route.useSearch();
  const settings = useSettings();
  const { user: currentUser, isPending: authPending } = useCurrentUserState();
  const nerveHits = useJournal((j) => j.nerveHits);
  const addEntry = useJournal((j) => j.add);
  const removeEntry = useJournal((j) => j.remove);
  const items = useNegotiate((s) => s.items);
  // Persist middleware can finish before React switches from its initial
  // hydration snapshot to the live store. Keep actions fail-closed until the
  // mounted effect synchronizes both layers.
  const [negotiationReady, setNegotiationReady] = useState(false);
  const stopSession = useSession((s) => s.stop);
  const setStep = useSession((s) => s.setStep);
  const setTie = useSession((s) => s.setTie);
  const setFurniture = useSession((s) => s.setFurniture);
  const startSession = useSession((s) => s.start);
  const resetSession = useSession((s) => s.reset);
  const stopped = useSession((s) => s.stopped);
  const startedAt = useSession((s) => s.startedAt);
  const stopReason = useSession((s) => s.stopReason);
  const yellowAt = useSession((s) => s.yellowAt);
  const stepIndex = useSession((s) => s.stepIndex);
  const tieSlug = useSession((s) => s.tieSlug);
  const furnitureSlug = useSession((s) => s.furnitureSlug);
  const derivedPolicy = useMemo(() => buildStudioNegotiationPolicy(items), [items]);
  // Keep the previous policy object when the policy itself has not changed.
  // A cross-tab rehydrate replaces `items` with a new array even when every
  // rank is identical, and everything derived from it — operationalLimits, the
  // policy object, the capture context — changed identity with it. That re-ran
  // the report effect below and replaced a completed model report with the
  // local "not requested" one, after the batch had already been consumed and
  // could not be re-requested. negotiationKey is the content of the policy, so
  // comparing on it is the same test the rest of this route already uses.
  const policyRef = useRef(derivedPolicy);
  if (policyRef.current.negotiationKey !== derivedPolicy.negotiationKey) {
    policyRef.current = derivedPolicy;
  }
  const negotiationPolicy = policyRef.current;
  const { operationalLimits, negotiationKey, mediaBlocked, voiceBlocked } = negotiationPolicy;
  const captureContextKey = `${tieSlug ?? ""}|${furnitureSlug ?? ""}|${negotiationKey}`;
  const [capture, setCapture] = useState<CaptureResult | null>(null);
  const [report, setReport] = useState<CoachReport | null>(null);
  const [observationReport, setObservationReport] = useState<ObservationReport | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelStatus>("not_requested");
  const [pending, setPending] = useState(false);
  const [analysisConsumed, setAnalysisConsumed] = useState(false);
  const [triage, setTriage] = useState<TriageState>("none");
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [providerFailure, setProviderFailure] = useState<string | null>(null);
  const [cloudVision, setCloudVision] = useState<AiVisionAvailability | null>(null);
  const [refusal, setRefusal] = useState(false);
  const [savedReportRevision, setSavedReportRevision] = useState<string | null>(null);
  const [savedEntryId, setSavedEntryId] = useState<string | null>(null);
  const [micArmed, setMicArmed] = useState(false);
  const micArmedRef = useRef(false);
  const [micStatus, setMicStatus] = useState<
    "idle" | "starting" | "active" | "error" | "unsupported"
  >("idle");
  const analysisRequestRef = useRef(0);
  const mountedRef = useRef(true);
  const currentContextRef = useRef(captureContextKey);
  const captureContextAtCommitRef = useRef<string | null>(null);
  currentContextRef.current = captureContextKey;
  const tie = getTie(tieSlug ?? "");
  const instructorOnlyTie = tie?.minutes[1] === 0;
  const tieBlocked = negotiationPolicy.isTieBlocked(tieSlug);
  const furnitureBlocked = negotiationPolicy.isFurnitureBlocked(furnitureSlug);
  const missingTie = missingTieLimits(tieSlug, items);
  const missingFurniture = missingFurnitureLimits(furnitureSlug, items);
  const studioVoice = settings.voice && !voiceBlocked;
  const currentStep = tie?.steps[stepIndex];
  // A step can carry its own limit on top of its tie's — karada's optional pass
  // between the legs needs the `crotch` row, not just `torso`. The lesson page
  // enforced this and Studio did not, so the step was still shown and spoken.
  // Fail closed until the negotiation store has hydrated.
  const missingStepRows = missingStepLimits(currentStep, items);
  const stepBlocked =
    (currentStep?.limitIds?.length ?? 0) > 0 && (!negotiationReady || missingStepRows.length > 0);
  // The `photos` limit gates every lens, this one included. Fail closed until
  // the persisted negotiation snapshot has hydrated: the pre-hydration store is
  // the empty default, which would read as "nothing agreed" and then flip open,
  // or — worse, if the default ever gains a yes — open before the real answer
  // arrives.
  const cameraGateReason = stopped
    ? "session-stopped"
    : !negotiationReady || mediaBlocked
      ? "photos-not-agreed"
      : "enabled";

  useEffect(() => {
    let live = true;
    void aiVisionAvailability()
      .then((result) => {
        if (live) setCloudVision(result);
      })
      .catch(() => {
        if (live) setCloudVision(null);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const api = useNegotiate.persist;
    const finish = () => setNegotiationReady(true);
    const unsubscribe = api.onFinishHydration(finish);
    if (api.hasHydrated()) finish();
    return unsubscribe;
  }, []);

  useEffect(() => {
    const snapshot = () => ({
      items: useNegotiate.getState().items,
      flags: useSettings.getState(),
    });
    const signature = () => {
      const { items, flags } = snapshot();
      return studioPolicySignature(items, flags);
    };
    let lastSignature = signature();
    let lastSnapshot = snapshot();
    let pending: ReturnType<typeof setTimeout> | null = null;
    const invalidateAcrossTabs = (event: StorageEvent) => {
      if (event.key !== null && event.key !== "knotty-negotiate" && event.key !== "knotty-settings")
        return;
      // The consent-bearing stores rehydrate from their own storage listeners;
      // that resolves in a microtask, so compare on the next task. Reload only
      // when the gating policy actually changed — a note or name keystroke in
      // another tab must not reload-storm this page and discard a live capture.
      if (pending !== null) clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        const next = signature();
        if (next === lastSignature) return;
        const previousSnapshot = lastSnapshot;
        const nextSnapshot = snapshot();
        lastSignature = next;
        lastSnapshot = nextSnapshot;
        // Only a change that takes something away justifies throwing the page
        // away with it. An approval added in the other tab re-derives through
        // the store subscription this route already has, so reloading for it
        // only destroys a running scene's clock, step and pending capture.
        if (
          !policyRestrictionIncreased(
            previousSnapshot.items,
            nextSnapshot.items,
            previousSnapshot.flags,
            nextSnapshot.flags,
          )
        )
          return;
        // Never reload out of a stop. The persisted session keeps `stopped`,
        // but the red alert's report and the triage answer are route state and
        // a reload discards them mid-stop. A limit revoked in another tab must
        // never do that: a stopped
        // session already blocks every action, which is stricter than anything
        // the new policy could impose, and the gating re-derives from the store
        // on the next render once the session is reset.
        if (useSession.getState().stopped) return;
        analysisRequestRef.current += 1;
        captureContextAtCommitRef.current = null;
        micArmedRef.current = false;
        stopCoachVoice();
        window.location.reload();
      }, 0);
    };
    window.addEventListener("storage", invalidateAcrossTabs);
    return () => {
      if (pending !== null) clearTimeout(pending);
      window.removeEventListener("storage", invalidateAcrossTabs);
    };
  }, []);

  useEffect(() => {
    if (tieBlocked || instructorOnlyTie) useSession.getState().setTie(undefined);
    if (furnitureBlocked) useSession.getState().setFurniture(undefined);
  }, [tieBlocked, instructorOnlyTie, furnitureBlocked]);

  useEffect(() => {
    if (!studioVoice) stopCoachVoice();
  }, [studioVoice]);

  const appliedDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!negotiationReady) return;
    const tuple = `${search.tie ?? ""}|${search.step ?? ""}`;
    if (appliedDeepLinkRef.current === tuple) return;
    appliedDeepLinkRef.current = tuple;
    if (search.tie) {
      const requestedTie = getTie(search.tie);
      const requestedTieAllowed =
        requestedTie != null &&
        requestedTie.minutes[1] > 0 &&
        !negotiationPolicy.isTieBlocked(search.tie);
      setTie(requestedTieAllowed ? search.tie : undefined);
      if (
        requestedTieAllowed &&
        requestedTie &&
        search.step != null &&
        search.step < requestedTie.steps.length
      ) {
        setStep(search.step);
      }
    }
  }, [negotiationPolicy, negotiationReady, search.tie, search.step, setTie, setStep]);

  useEffect(() => {
    useSession.getState().tick(Date.now());
    const id = window.setInterval(() => useSession.getState().tick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const startSessionIfNeeded = useCallback(() => {
    if (!useSession.getState().startedAt) startSession();
  }, [startSession]);

  const stopAlertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settings.listen || !micArmed) return;
    return listenForWords(
      // The plain words "red" and "yellow" are always armed alongside the
      // configured words: with a custom yellow word set, leaving "yellow" out
      // made the t === "yellow" branch below unreachable.
      [settings.safeword, settings.yellowWord, "red", "yellow"],
      (w) => {
        const t = w.toLowerCase();
        if (t === settings.safeword.toLowerCase() || t === "red") stopSession("safeword");
        // Yellow is information, not a stop: it raises a check-in banner and
        // leaves the session running, which is what the knowledge base teaches.
        else if (t === settings.yellowWord.toLowerCase() || t === "yellow") {
          useSession.getState().flagYellow();
        }
      },
      (status) => {
        setMicStatus(status);
        if (status === "error" || status === "unsupported" || status === "idle") {
          micArmedRef.current = false;
          setMicArmed(false);
        }
      },
    );
  }, [settings.listen, micArmed, settings.safeword, settings.yellowWord, stopSession]);

  const yellowAlertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (yellowAt !== null) yellowAlertRef.current?.focus({ preventScroll: true });
  }, [yellowAt]);

  const captureContextRef = useRef(captureContextKey);

  useEffect(() => {
    const contextChanged = captureContextRef.current !== captureContextKey;
    captureContextRef.current = captureContextKey;
    setSavedReportRevision(null);
    setSavedEntryId(null);
    setRefusal(false);
    analysisRequestRef.current += 1;
    setPending(false);
    setAnalysisError(null);
    if (contextChanged && capture) {
      stopCoachVoice();
      captureContextAtCommitRef.current = null;
      setCapture(null);
      setReport(null);
      setObservationReport(null);
      setModelStatus("not_requested");
      setProviderFailure(null);
      setAnalysisConsumed(false);
      setTriage("none");
    }
  }, [capture, captureContextKey]);
  const captureMatchesContext =
    capture !== null && captureContextAtCommitRef.current === captureContextKey;
  const det = useMemo(() => {
    if (!capture || !captureMatchesContext) return null;
    return buildDeterministic(capture.observations, null);
  }, [capture, captureMatchesContext]);
  const contextBoundReport = capture && !captureMatchesContext ? null : report;
  const contextBoundObservationReport =
    capture && !captureMatchesContext ? null : observationReport;
  const reportRevision = useMemo(() => {
    if (!contextBoundReport || !contextBoundObservationReport) return null;
    return [
      capture?.consent.batchId ?? "no-media",
      modelStatus,
      contextBoundObservationReport.schema_version,
      contextBoundObservationReport.source_ledger_revision,
      contextBoundObservationReport.report_type,
      contextBoundObservationReport.disposition,
      contextBoundObservationReport.next_step_id,
      contextBoundReport.final.coaching,
      contextBoundReport.final.flags.map((flag) => `${flag.code}:${flag.severity}`).join(","),
    ].join("|");
  }, [capture?.consent.batchId, contextBoundObservationReport, contextBoundReport, modelStatus]);
  const currentReportSaved = reportRevision !== null && savedReportRevision === reportRevision;

  useEffect(() => {
    if (!stopped) return;
    analysisRequestRef.current += 1;
    stopCoachVoice();
    micArmedRef.current = false;
    setMicArmed(false);
    setPending(false);
    captureContextAtCommitRef.current = null;
    setCapture(null);
    stopAlertRef.current?.focus();
  }, [stopped]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      analysisRequestRef.current += 1;
      currentContextRef.current = "";
      captureContextAtCommitRef.current = null;
      micArmedRef.current = false;
      stopCoachVoice();
    };
  }, []);

  useEffect(() => {
    if (!det || !capture) return;
    if (captureContextAtCommitRef.current !== currentContextRef.current) return;
    if (useSession.getState().stopped) return;
    // A completed model report is one-use: the batch cannot be re-requested.
    // This effect keys on nerveHits, so saving the report to the journal (or
    // any other tab's journal write) used to re-run it and overwrite the
    // completed report with the local not-requested one.
    if (modelStatus !== "not_requested") return;
    const next = fuseCoach({
      det,
      frames: capture.observations,
      llm: null,
      tie,
      stepIndex,
      elapsedSec: useSession.getState().elapsed,
      priorNerveHits: nerveHits,
      hardNos: operationalLimits.map((item) => item.label),
    });
    setReport(next);
    setObservationReport(
      buildObservationReport({
        mediaMode: capture.kind === "video" ? "selected_video_stills" : "static_photos",
        consent: capture.consent,
        quality: capture.quality,
        allowedFrameIds: capture.frameLabels,
        modelStatus: "not_requested",
      }),
    );
    setRefusal(false);
    setModelStatus("not_requested");
    if (next.final.recommend === "stop") stopSession("coach");
  }, [det, capture, tie, stepIndex, nerveHits, operationalLimits, stopSession, modelStatus]);

  useEffect(() => {
    if (triage === "none") return;
    // A direct symptom/consent report supersedes every prior visual result.
    // Invalidate the request and capture-derived coach text so an urgent action
    // cannot be displayed or journaled beside stale visual coaching.
    analysisRequestRef.current += 1;
    setPending(false);
    setReport(null);
    setSavedReportRevision(null);
    setAnalysisError(null);
    setAnalysisConsumed(true);
    setRefusal(false);
    setModelStatus("not_requested");
    setObservationReport(
      buildObservationReport({
        mediaMode: capture
          ? capture.kind === "video"
            ? "selected_video_stills"
            : "static_photos"
          : "no_media",
        consent: capture?.consent,
        quality: capture?.quality,
        allowedFrameIds: capture?.frameLabels,
        modelStatus: "not_requested",
        triage,
      }),
    );
    stopSession(
      triage === "emergency"
        ? "medical-emergency"
        : triage === "prompt_medical"
          ? "medical"
          : "consent",
    );
  }, [capture, triage, stopSession]);

  async function runAnalyze() {
    if (!mountedRef.current) return;
    if (!capture || !det) return;
    if (authEnabled && !currentUser) {
      setAnalysisError("Sign in before sending selected stills to xAI.");
      return;
    }
    if (captureContextAtCommitRef.current !== currentContextRef.current) return;
    const sessionSnapshot = useSession.getState();
    if (sessionSnapshot.stopped || analysisConsumed) return;
    const request = ++analysisRequestRef.current;
    const requestContext = currentContextRef.current;
    setAnalysisConsumed(true);
    setPending(true);
    setRefusal(false);
    setAnalysisError(null);
    try {
      const res = await analyzeRope({
        data: {
          images: capture.jpegs.slice(0, 3),
          frameLabels: capture.frameLabels.slice(0, 3),
          deterministic: det,
          tieSlug,
          stepIndex,
          elapsedSec: sessionSnapshot.elapsed,
          hardNos: operationalLimits.map((item) =>
            `${item.id}: ${item.label}`.slice(0, MAX_HARD_NO_LENGTH),
          ),
          triage,
          media: {
            mode: capture.kind === "video" ? "selected_video_stills" : "static_photos",
            quality: {
              sharpness: capture.quality.sharpness,
              exposure: capture.quality.exposure,
              score: capture.quality.score,
            },
          },
          consent: capture.consent,
        },
      });
      const liveNegotiationPolicy = buildStudioNegotiationPolicy(useNegotiate.getState().items);
      if (
        !mountedRef.current ||
        request !== analysisRequestRef.current ||
        requestContext !== currentContextRef.current ||
        captureContextAtCommitRef.current !== requestContext ||
        useSession.getState().stopped
      )
        return;
      if (res.ok) {
        setProviderFailure(
          res.providerFailure
            ? providerFailureMessage(res.providerFailure, res.retryAfterMs)
            : null,
        );
        setRefusal(res.refusal);
        setReport(res.report);
        setObservationReport(res.observationReport);
        setModelStatus(res.modelStatus);
        if (
          res.observationReport.urgent_stop ||
          res.observationReport.disposition === "do_not_proceed" ||
          res.selfAudit.hardLimit
        ) {
          stopSession("observation");
        } else if (
          useSettings.getState().voice &&
          !liveNegotiationPolicy.voiceBlocked &&
          !micArmedRef.current
        ) {
          void playCoachVoice(res.report.final.speak, true);
        }
      } else {
        setProviderFailure(null);
        setAnalysisError(analyzeErrorMessage(res));
        // Only a server-declared retryable admission denial before durable
        // reservation can reopen this batch. Never reopen after reservation,
        // selected-media dispatch, an ambiguous outcome, or replay.
        if (res.retryableBeforeProvider && res.providerAttempted === false) {
          setAnalysisConsumed(false);
        }
      }
    } catch (cause) {
      if (mountedRef.current && request === analysisRequestRef.current) {
        // A thrown failure carries no server verdict, so the batch stays
        // closed: it may already have been reserved. Only the message can
        // improve, and it must never be a raw framework or validator string.
        setAnalysisError(analyzeThrownMessage(cause));
        // The one exception: the server tags request-validation failures,
        // which run before the handler and so before any reservation.
        if (analyzeThrownBeforeDispatch(cause)) setAnalysisConsumed(false);
      }
    } finally {
      if (mountedRef.current && request === analysisRequestRef.current) setPending(false);
    }
  }

  const acceptCapture = useCallback((next: CaptureResult) => {
    analysisRequestRef.current += 1;
    stopCoachVoice();
    captureContextAtCommitRef.current = currentContextRef.current;
    setPending(false);
    setAnalysisError(null);
    setProviderFailure(null);
    setRefusal(false);
    setReport(null);
    setObservationReport(null);
    setModelStatus("not_requested");
    setAnalysisConsumed(false);
    // Capture was only possible after the action-first screen was answered
    // "none". Preserve that context so CameraCapture keeps the committed
    // permission ledger, withdrawal controls, and expiry timer for this batch.
    setCapture(next);
  }, []);

  const discardCapture = useCallback(() => {
    analysisRequestRef.current += 1;
    stopCoachVoice();
    captureContextAtCommitRef.current = null;
    setPending(false);
    setAnalysisError(null);
    setProviderFailure(null);
    setRefusal(false);
    setReport(null);
    setObservationReport(null);
    setModelStatus("not_requested");
    setAnalysisConsumed(false);
    setTriage("none");
    setCapture(null);
  }, []);

  const spoke = useRef<number | null>(null);
  useEffect(() => {
    if (spoke.current === null) {
      spoke.current = stepIndex;
      return;
    }
    if (spoke.current === stepIndex) return;
    spoke.current = stepIndex;
    if (stopped || stepBlocked) return;
    const line = tie?.steps[stepIndex]?.speak;
    if (line && studioVoice && !micArmed) void playCoachVoice(line, studioVoice);
  }, [stepIndex, stopped, stepBlocked, tie, studioVoice, micArmed]);

  const captureReadiness = capture ? captureReadinessForAnalyze(capture.quality) : null;

  return (
    <div className="mx-auto max-w-5xl px-5 pt-8 pb-36 md:pb-8">
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 border-y border-border bg-bg px-5 py-2 md:hidden">
        {stopped ? (
          <Button asChild variant="danger" className="w-full">
            <Link to="/emergency">Emergency · session stopped</Link>
          </Button>
        ) : (
          <Button
            variant="danger"
            className="h-auto min-h-11 w-full whitespace-normal break-words py-2"
            aria-label={`Stop the session now (safeword: ${settings.safeword})`}
            onClick={() => stopSession("safeword-button")}
          >
            Stop · {settings.safeword}
          </Button>
        )}
      </div>
      {!stopped && yellowAt !== null && (
        <div
          ref={yellowAlertRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          className="mb-6 rounded-lg border border-warn/40 bg-warn/10 p-4 outline-none focus:ring-2 focus:ring-warn"
        >
          <p className="font-display text-3xl text-warn">Yellow</p>
          <p className="mt-1 text-sm text-fg">
            Stop adding and check directly. Ask what changed and what they need — do not bargain,
            finish a wrap first, or wait for another signal. The session is still running; clear
            this once you have actually checked in.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                useSession.getState().clearYellow();
                useSession.getState().checked();
              }}
            >
              Checked in
            </Button>
            <Button variant="danger" onClick={() => stopSession("safeword-button")}>
              Stop the scene
            </Button>
          </div>
        </div>
      )}
      {stopped && (
        <div
          ref={stopAlertRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          className="mb-6 rounded-lg border border-danger/40 bg-danger/10 p-4 outline-none focus:ring-2 focus:ring-danger"
        >
          <p className="font-display text-3xl text-danger-text">Stop</p>
          {stopReason && (
            <p className="mt-1 text-xs uppercase tracking-wide text-muted">
              {stopReason === "safeword"
                ? "Safeword heard"
                : stopReason === "coach" || stopReason === "observation"
                  ? "Stopped by an observation flag"
                  : stopReason === "medical-emergency" || stopReason === "medical"
                    ? "Stopped for a medical concern"
                    : stopReason === "checkin-concern"
                      ? "Stopped at a check-in concern"
                      : stopReason === "consent"
                        ? "Stopped at the consent triage"
                        : "Stopped manually"}
            </p>
          )}
          <p className="mt-1 text-sm text-fg">
            Stop the activity. Support the person's position and release without creating a fall.
            Call emergency services for abnormal breathing, unresponsiveness, seizure, chest pain, a
            serious fall, stroke-like signs, major weakness, or concerning symptoms after neck
            pressure. Seek prompt assessment for persistent or worsening symptoms after release.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                analysisRequestRef.current += 1;
                stopCoachVoice();
                setCapture(null);
                captureContextAtCommitRef.current = null;
                setReport(null);
                setObservationReport(null);
                setAnalysisConsumed(false);
                setTriage("none");
                resetSession();
              }}
            >
              Reset studio
            </Button>
            <Button asChild variant="danger">
              <Link to="/emergency">Emergency card</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/aftercare">Aftercare</Link>
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-muted">Studio</p>
          <h1 className="mt-1 font-display text-4xl">Camera & analyze</h1>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
          <Badge variant="danger">{settings.safeword}</Badge>
          <div className="flex flex-col items-center">
            <SessionClock limitSec={settings.circulationMins * 60} />
            {startedAt !== null && (
              <p className="text-xs text-subtle">
                Clock started{" "}
                {new Date(startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </p>
            )}
          </div>
          {!stopped && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (startedAt === null) startSessionIfNeeded();
                else startSession();
                useSession.getState().checked();
              }}
            >
              {startedAt === null ? "Start clock" : "Restart clock"}
            </Button>
          )}
          {/* Same session, same store — this only strips the chrome so the
              clock and the stop control are readable at arm's length. */}
          <Button asChild variant="outline" size="sm">
            <Link to="/rig">Rig mode</Link>
          </Button>
        </div>
      </div>
      {operationalLimits.length > 0 && (
        // Everything starts at no, so this listed forty red lines in one
        // paragraph on first run and nothing in it could be read or acted on.
        <details className="mt-4 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger-text">
          <summary className="cursor-pointer">
            {operationalLimits.length} not approved (no or unresolved maybe) — this session stays
            inside what you have agreed.{" "}
            <Link to="/negotiate" className="underline underline-offset-2">
              Open Negotiate
            </Link>
          </summary>
          <p className="mt-2 leading-relaxed">
            {operationalLimits.map((item) => `${item.label} (${item.rank})`).join(" · ")}
          </p>
        </details>
      )}
      {settings.listen && !stopped && (
        <div className="mt-3 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">
          <button
            type="button"
            className="font-medium text-fg underline-offset-2 hover:underline"
            onClick={() => {
              if (micArmed) {
                micArmedRef.current = false;
                setMicArmed(false);
                setMicStatus("idle");
              } else {
                setMicStatus("starting");
                micArmedRef.current = true;
                setMicArmed(true);
              }
            }}
          >
            {micArmed
              ? "Turn off optional mic word detection"
              : "Enable optional mic word detection for this session"}
          </button>
          <span className="ml-2" role="status" aria-live="polite">
            Status: {micStatus}. It surfaces your configured words plus a called-out "red" or
            "yellow"; convenience only, never a safety control.
          </span>
        </div>
      )}
      <CirculationBanner
        minutes={settings.circulationMins}
        voice={studioVoice}
        micArmed={micArmed}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <label htmlFor="studio-tie" className="text-xs uppercase tracking-wide text-subtle">
            Tie
          </label>
          <select
            id="studio-tie"
            className="mt-1 h-11 w-full rounded-md border border-border bg-elevated px-3 text-sm"
            value={tieSlug ?? ""}
            disabled={stopped || pending}
            onChange={(e) => {
              if (useSession.getState().stopped || pending) return;
              setTie(e.target.value || undefined);
            }}
          >
            <option value="">Freeform</option>
            {TIES.map((t) => (
              <option
                key={t.slug}
                value={t.slug}
                disabled={t.minutes[1] === 0 || negotiationPolicy.isTieBlocked(t.slug)}
              >
                {t.name}
                {t.minutes[1] === 0
                  ? " — instructor route"
                  : negotiationPolicy.isTieBlocked(t.slug)
                    ? ` — waits for yes on: ${missingTieLimits(t.slug, items)
                        .map((row) => row.label)
                        .join(", ")}`
                    : ""}
              </option>
            ))}
          </select>
          <label
            htmlFor="studio-surface"
            className="mt-3 block text-xs uppercase tracking-wide text-subtle"
          >
            On
          </label>
          <select
            id="studio-surface"
            className="mt-1 h-11 w-full rounded-md border border-border bg-elevated px-3 text-sm"
            value={furnitureSlug ?? ""}
            disabled={stopped || pending}
            onChange={(e) => {
              if (useSession.getState().stopped || pending) return;
              setFurniture(e.target.value || undefined);
            }}
          >
            <option value="">Floor / bed</option>
            {DUNGEON.map((d) => (
              <option
                key={d.slug}
                value={d.slug}
                disabled={negotiationPolicy.isFurnitureBlocked(d.slug)}
              >
                {d.name}
                {negotiationPolicy.isFurnitureBlocked(d.slug)
                  ? ` — waits for yes on: ${missingFurnitureLimits(d.slug, items)
                      .map((row) => row.label)
                      .join(", ")}`
                  : ""}
              </option>
            ))}
          </select>
          <p className="mt-2 text-xs text-muted">
            Set limits on{" "}
            <Link to="/negotiate" className="underline underline-offset-2">
              Negotiate
            </Link>
            {missingTie.length > 0 || missingFurniture.length > 0
              ? " to enable blocked options."
              : "."}
          </p>
          {tie && (
            <div className="mt-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-muted">
                  Step {stepIndex + 1}/{tie.steps.length}: {tie.steps[stepIndex]?.title}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={stopped || pending || stepIndex === 0}
                  onClick={() => {
                    if (useSession.getState().stopped || pending) return;
                    startSessionIfNeeded();
                    setStep(stepIndex - 1);
                  }}
                >
                  Prev
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={stopped || pending || stepIndex >= tie.steps.length - 1}
                  onClick={() => {
                    if (useSession.getState().stopped || pending) return;
                    startSessionIfNeeded();
                    setStep(stepIndex + 1);
                  }}
                >
                  Next
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={stopped || stepBlocked}
                  onClick={() => {
                    if (useSession.getState().stopped || stepBlocked) return;
                    micArmedRef.current = false;
                    setMicArmed(false);
                    setMicStatus("idle");
                    const line = tie.steps[stepIndex]?.speak;
                    if (line) void playCoachVoice(line, studioVoice);
                  }}
                >
                  {stopped ? "Speak step — stopped" : "Speak step"}
                </Button>
              </div>
              {!stopped && !studioVoice && (
                <p className="mt-2 text-xs text-muted">
                  Browser voice is ready; enable cloud voice in Settings only if you want cloud
                  narration.
                </p>
              )}
              {stepBlocked ? (
                <div className="mt-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-3 text-sm">
                  <p className="font-medium text-fg">This step needs its own yes.</p>
                  <p className="mt-1 leading-relaxed text-muted">
                    {missingStepRows.length > 0
                      ? `${missingStepRows.map((row) => row.label).join(", ")} is not agreed, so this step is not shown or spoken here. Skip it with Next, or set it to yes on the negotiation page together.`
                      : "Loading the negotiated limits for this step."}
                  </p>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-fg">
                    {tie.steps[stepIndex]?.rigger}
                  </p>
                  <p className="mt-1 text-xs text-muted">Check. {tie.steps[stepIndex]?.check}</p>
                  <div className="mx-auto mt-3 h-64 w-36">
                    <RopeFigure
                      pose={tie.steps[stepIndex]?.expected.pose}
                      view={tie.steps[stepIndex]?.expected.view}
                      wraps={tie.steps.slice(0, stepIndex + 1).flatMap((x) => x.wraps)}
                      nerves={tie.nerves}
                      compact
                      className="text-muted"
                    />
                  </div>
                </>
              )}
              {det && (
                <p className="text-center text-xs tabular-nums text-subtle">
                  Image heuristic marked {det.wrapCount} possible horizontal rope-like feature
                  {det.wrapCount === 1 ? "" : "s"}. This does not validate the selected tie or step.
                </p>
              )}
            </div>
          )}
          {cameraGateReason === "photos-not-agreed" && (
            <div className="mt-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-3 text-sm">
              <p className="font-medium text-fg">The camera waits on a negotiated limit.</p>
              <p className="mt-1 leading-relaxed text-muted">
                Photos and video for coaching is not agreed yet, so no lens opens here — the
                practice cam on a lesson page waits on the same line.
              </p>
              <Button asChild size="sm" variant="outline" className="mt-2">
                <Link to="/negotiate">Open the negotiated limits</Link>
              </Button>
            </div>
          )}
          <div className="mt-4">
            <CameraCapture
              key={captureContextKey}
              onCapture={acceptCapture}
              onDiscard={discardCapture}
              onOpen={startSessionIfNeeded}
              cloudConfigured={cloudVision?.configured === true}
              disabled={cameraGateReason !== "enabled"}
            />
          </div>
          {capture && captureMatchesContext && (
            <WrapOverlay src={capture.preview} obs={capture.previewObservation} />
          )}
          {captureReadiness && captureMatchesContext && (
            <div
              className={`mt-3 rounded-lg border px-3 py-3 text-sm ${
                captureReadiness.suggestRetake
                  ? "border-warn/40 bg-warn/10 text-fg"
                  : "border-border bg-surface text-muted"
              }`}
            >
              <p className="font-medium text-fg">{captureReadiness.headline}</p>
              <p className="mt-1 leading-relaxed">{captureReadiness.detail}</p>
            </div>
          )}
        </div>
        <div className="space-y-4">
          <CoachPanel
            report={contextBoundReport}
            observationReport={contextBoundObservationReport}
            modelStatus={modelStatus}
            voice={studioVoice && !micArmed}
            pending={pending}
            refusal={refusal}
            halted={stopped}
            captureQuality={capture && captureMatchesContext ? capture.quality : null}
            providerNote={captureMatchesContext ? providerFailure : null}
          />
          {analysisError && (
            <p className="text-sm text-danger-text" role="alert">
              {analysisError}
            </p>
          )}
          {cloudVision && !cloudVision.configured && (
            <p className="text-xs text-muted">
              {cloudVision.reason === "no_database"
                ? "This deployment has no database, so a batch cannot be reserved and nothing can be sent for cloud analysis. Stills stay on this device and you get the local read only."
                : cloudVision.reason === "origin_not_trusted"
                  ? "Cloud Analyze is not allowed from this address"
                  : cloudVision.reason === "auth_required"
                    ? "Cloud Analyze is off in this deployment because accounts are not enabled, so stills stay on this device and you get the local read only."
                    : "Cloud analysis is switched off for this app, so stills stay on this device and you get the local read only."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {authEnabled && !currentUser && !authPending ? (
              <Button asChild>
                <Link to="/login">Sign in to analyze selected stills</Link>
              </Button>
            ) : (
              <Button
                onClick={() => void runAnalyze()}
                disabled={
                  authPending ||
                  !capture ||
                  !captureMatchesContext ||
                  pending ||
                  stopped ||
                  (cloudVision !== null && !cloudVision.configured) ||
                  analysisConsumed
                }
              >
                {authPending
                  ? "Checking sign-in…"
                  : analysisConsumed
                    ? "Batch already submitted"
                    : "Analyze selected stills once"}
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/checkin">Open direct check-in</Link>
            </Button>
            <Button
              variant="danger"
              aria-label={`Stop the session now (safeword: ${settings.safeword})`}
              className="hidden md:inline-flex"
              onClick={() => stopSession("safeword-button")}
            >
              {settings.safeword}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!contextBoundReport || !contextBoundObservationReport}
              onClick={() => {
                if (!contextBoundReport || !contextBoundObservationReport) return;
                const payload = {
                  exportedAt: Date.now(),
                  coach: contextBoundReport,
                  observation: contextBoundObservationReport,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], {
                  type: "application/json",
                });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = `knotty-report-${Date.now()}.json`;
                a.click();
                window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}
            >
              Export report
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={
                !contextBoundReport ||
                !contextBoundObservationReport ||
                !reportRevision ||
                currentReportSaved
              }
              onClick={() => {
                if (!contextBoundReport || !contextBoundObservationReport || !reportRevision)
                  return;
                const snapshot = useSession.getState();
                if (savedEntryId) removeEntry(savedEntryId);
                const entryId = addEntry({
                  tieSlug: snapshot.tieSlug,
                  minutes: Math.round(snapshot.elapsed / 60),
                  notes: contextBoundReport.final.coaching.slice(0, 280),
                  flags: contextBoundReport.final.flags.map((flag) => flag.code),
                  disposition: contextBoundObservationReport.disposition,
                  limitations: contextBoundObservationReport.limitations.slice(0, 6),
                  sourceIds: contextBoundObservationReport.source_ids,
                });
                setSavedEntryId(entryId);
                setSavedReportRevision(reportRevision);
              }}
            >
              {currentReportSaved
                ? "Saved on this device"
                : savedEntryId
                  ? "Update journal report"
                  : "Save to journal"}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-subtle">
            Captures stay in page memory until replaced, stopped, or the page closes; the journal
            never saves them. One Analyze request sends only selected compressed stills and generic
            frame labels to xAI. A fixed, non-sensitive request must first confirm zero data
            retention, and the selected-media response must confirm it again before the app reads
            the body. A missing confirmation is discarded, but an already-initiated request cannot
            be recalled. Closed consequence floors can force a stop or instructor route, but model
            misses remain possible and no report is clearance.
          </p>
        </div>
      </div>
    </div>
  );
}

function SessionClock({ limitSec }: { limitSec: number }) {
  const elapsed = useSession((state) => state.elapsed);
  return <ClockRing elapsed={elapsed} limitSec={limitSec} label="reminder" />;
}

function CirculationBanner({
  minutes,
  voice,
  micArmed,
}: {
  minutes: number;
  voice: boolean;
  micArmed: boolean;
}) {
  const lastCheckAt = useSession((state) => state.lastCheckAt);
  const reminderTick = useSession((state) => state.elapsed);
  const stopped = useSession((state) => state.stopped);
  const nagged = useRef(false);
  const due = reminderTick >= 0 && !!lastCheckAt && Date.now() - lastCheckAt > minutes * 60 * 1000;

  useEffect(() => {
    if (due && voice && !micArmed && !stopped && !nagged.current) {
      nagged.current = true;
      void playCoachVoice(DIRECT_CHECK_REMINDER, voice, { reviewed: true });
    }
    if (!due) nagged.current = false;
  }, [due, voice, micArmed, stopped]);

  // The container is always mounted so the live region exists before its content
  // changes; announcing from a region inserted at the same moment is unreliable.
  // This used to be a bare <p>, so the reminder appeared with no announcement at
  // all — and on a long page, off-screen and silent for a sighted user too.
  // Polite, not assertive: the copy itself says this is not a safety deadline.
  return (
    <div role="status" aria-live="polite">
      {!due ? null : (
        <p className="mt-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">
          The optional direct-check reminder elapsed. It is not a safety deadline or clearance.{" "}
          <Link to="/checkin" className="underline">
            Log it
          </Link>
        </p>
      )}
    </div>
  );
}
