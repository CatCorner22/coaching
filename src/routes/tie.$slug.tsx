import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { LearnMediaPanel } from "@/components/learn/learn-media";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AcademyCoachPanel,
  AcademyShell,
  BeforeYouStart,
  InstructorPrepCard,
  StepCard,
  StepFilmstrip,
  StepNav,
  StepProgress,
  StopStrip,
  TieStepFigure,
  emptyStepConfirm,
  type StepConfirm,
} from "@/components/learn";
import { bulletsOrFallback } from "@/lib/learn/plain-language";
import { tieStepVoiceInput } from "@/lib/learn/voice-script";
import {
  getAcademyTie,
  getKnot,
  isFoundationTie,
  isInstructorRoute,
  requiresStepConfirmation,
} from "@/lib/kb";
import { tieShape, tieShapeBlurb, tieShapeLabel } from "@/lib/kb/tie-factories";
import { missingStepLimits, missingTieLimits } from "@/lib/studio/negotiation";
import { useMediaQuery } from "@/lib/use-media-query";
import { coachVoiceLabel } from "@/lib/voice/coach-profile";
import { useLearnProgress } from "@/lib/stores/learn-progress";
import { useNegotiate } from "@/lib/stores/negotiate";
import { useSettings } from "@/lib/stores/settings";
import { playCoachVoice } from "@/lib/voice/play";

export const Route = createFileRoute("/tie/$slug")({
  beforeLoad: async ({ params }) => {
    const { getAcademyTie } = await import("@/lib/kb");
    if (!getAcademyTie(params.slug)) throw notFound();
  },
  notFoundComponent: () => (
    <section className="px-5 py-16 text-muted">
      <h1 className="mb-3 font-display text-3xl text-fg">Tie not found</h1>
      <Link to="/library" className="underline">Library</Link>
    </section>
  ),
  component: TiePage,
});

function TiePage() {
  const { slug } = Route.useParams();
  // Step reconciliation lives in `getAcademyTie`, not here: it enriches the
  // catalog's steps rather than replacing them, so a guided tie keeps all of its
  // authored steps AND gains the Academy's per-step media and easy-read bullets.
  // Overriding again at this layer would hand back the raw catalog steps and
  // throw that enrichment away.
  const tie = useMemo(() => getAcademyTie(slug), [slug]);
  const cloudVoice = useSettings((settings) => settings.voice);
  const negotiationItems = useNegotiate((s) => s.items);
  const markStepComplete = useLearnProgress((s) => s.markStepComplete);
  const setLast = useLearnProgress((s) => s.setLast);
  const [step, setStep] = useState(0);
  const [confirm, setConfirm] = useState<StepConfirm>(emptyStepConfirm);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  useEffect(() => {
    setConfirm(emptyStepConfirm());
  }, [step]);

  // The route component is reused across slugs, so a step index survives the
  // navigation. Ten-step guided lessons sit next to one-step instructor routes;
  // carrying index 9 onto one of those indexes past the end of `tie.steps` and
  // takes the whole page down — including the stop conditions — so start every
  // entry at its first step.
  useEffect(() => {
    setStep(0);
  }, [slug]);

  useEffect(() => {
    if (tie) setLast({ kind: "tie", slug, step });
  }, [tie, slug, step, setLast]);

  if (!tie) {
    throw notFound();
  }

  const renderStep = Math.min(step, tie.steps.length - 1);
  const s = tie.steps[renderStep]!;
  const wraps = tie.steps.slice(0, renderStep + 1).flatMap((x) => x.wraps);
  const instructor = isInstructorRoute(tie);
  const foundation = isFoundationTie(slug);
  // Which of the three catalog shapes this entry is — a prop drill, a tie
  // taught step by step, or a named instructor route. Derived once so the
  // badge and the sentence under it can never disagree.
  const shape = tieShape(tie);
  // The dress-form subtitle is only true of a prop drill. A foundation slug can
  // also be an instructor route (shinju, hip-harness, chair), which must not
  // invite practice on an entry the app refuses to teach, or a guided tie
  // (single-column, karada), whose own steps put rope on a person once its
  // negotiated limit is agreed — telling that reader to work on a dress form
  // while step four says to watch her face is not caution, it is a page
  // contradicting itself. Only the practice foundations get the lesson
  // subtitle; the rest show their summary. The unconditional "not permission to
  // tie a person" banner below still applies to every entry either way.
  const dressFormPractice = foundation && shape === "practice";
  // Whether the reader must acknowledge Do and Check before advancing. Derived
  // from the tie itself, not from the Academy's slug list: double-column is a
  // guided tie the list never learned about, so keying the gate on membership
  // let it page past the cinch step — the step its own title calls "the step
  // that makes this safe" — without confirming anything.
  const mustConfirm = requiresStepConfirmation(tie);
  // README: a guided tie "stays blocked — in Studio and on the tie page —
  // until that limit is set to yes on /negotiate". Studio enforces its side
  // via the same table (buildStudioNegotiationPolicy); this is the tie page's
  // side, which had been promised in tieLimitIds' docstring but never wired
  // in. Fail-closed: an unhydrated store blocks like an unagreed limit does.
  const missingLimits = shape === "guided" ? missingTieLimits(slug, negotiationItems) : [];
  const limitsAgreed = missingLimits.length === 0;
  // Karada's optional pass between the legs is a second, separate limit that
  // the step's own copy insists on and nothing used to check.
  const missingStep = missingStepLimits(s, negotiationItems);
  const stepAgreed = missingStep.length === 0;
  const voiceLabel = coachVoiceLabel(cloudVoice);
  const bottomLines = bulletsOrFallback(s.bottomBullets, s.bottom);
  // Shared builder, not an inline literal: the server's reviewed-speech
  // allowlist composes the same narration through this function, and a page
  // that drifts by one word loses cloud voice for every step.
  const voiceStep = tieStepVoiceInput(s, step, tie.steps.length);

  function goNext() {
    markStepComplete("tie", slug, step);
    setStep((n) => n + 1);
  }

  // The coach panel carries the practice cam and step narration, so it is
  // part of what the limit gate holds back, not chrome around it.
  const coachPanel = !limitsAgreed ? null : (
    <AcademyCoachPanel
      voice={voiceStep}
      cloudVoice={cloudVoice}
      media={s.media}
      tie={tie}
      tieSlug={slug}
      stepIndex={renderStep}
      expectedBands={s.expected.wrapBands}
      tieContext={{
        pose: s.expected.pose,
        view: s.expected.view,
        nerves: tie.nerves,
        highlightIndex: wraps.length - 1,
      }}
      showCamera={!instructor}
      nyxPose={instructor ? null : undefined}
      nyxNudes={instructor ? [] : undefined}
    />
  );

  const stepFigure =
    s.media?.some((m) => m.kind === "diagram" || m.kind === "wraps") ? <LearnMediaPanel media={s.media.filter((m) => m.kind !== "video")} tieContext={{ pose: s.expected.pose, view: s.expected.view, nerves: tie.nerves, highlightIndex: wraps.length - 1 }} /> : (
      <figure className="px-4 py-4">
        <TieStepFigure
          pose={s.expected.pose}
          view={s.expected.view}
          wraps={wraps}
          nerves={tie.nerves}
          className="mx-auto aspect-[4/5] w-full max-w-[16rem] text-rope"
        />
        <figcaption className="mt-2 text-center text-[11px] uppercase tracking-wide text-subtle">
          {s.expected.view} · {s.expected.wrapBands} bands
        </figcaption>
      </figure>
    );

  return (
    <AcademyShell
      backTo={foundation ? "/learn" : "/library"}
      backLabel={foundation ? "Knotty Academy" : "Library"}
      eyebrow={tie.jp}
      title={tie.name}
      subtitle={
        dressFormPractice ? "Practice on an empty dress form — one step at a time." : tie.summary
      }
      goal={tie.goal}
      badges={
        <>
          {/* Shape first: it is the one badge that says what kind of entry this
              is, and it carries "Instructor route", so the duration badge below
              stays a duration and never stands in for the label. */}
          <Badge variant={shape === "guided" ? "accent" : "default"}>{tieShapeLabel(shape)}</Badge>
          {foundation && <Badge className="border-accent/30 bg-accent/10 text-accent">Easy-read lesson</Badge>}
          <Badge>{tie.level}</Badge>
          {tie.minutes[1] > 0 && <Badge>{`${tie.minutes[0]}–${tie.minutes[1]} min study`}</Badge>}
        </>
      }
      sidebar={
        <div className="hidden space-y-4 lg:block">
          <BeforeYouStart propOnly={shape !== "guided"} />
          {isDesktop && coachPanel}
          {instructor && <InstructorPrepCard tieName={tie.name} />}
        </div>
      }
    >
      <details open={isDesktop} className="rounded-lg border border-border p-4">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted lg:hidden">Preparation, safety &amp; supporting media</summary>
      <section className="rounded-lg border border-border bg-surface px-4 py-4 sm:px-5">
        {tie.prereqs.length > 0 && (
          <p className="mb-3 text-sm text-muted">
            Learn first:{" "}
            {tie.prereqs.map((prereq, index) => {
              const prerequisite = getAcademyTie(prereq);
              return (
                <span key={prereq}>
                  {index > 0 && ", "}
                  <Link to="/tie/$slug" params={{ slug: prereq }} className="text-accent hover:underline">
                    {prerequisite?.name ?? prereq}
                  </Link>
                </span>
              );
            })}
          </p>
        )}
        {/* Says up front what the reader may actually do with this entry,
            rather than leaving it to be inferred from a duration badge. */}
        {limitsAgreed && (
          <a
            href="#steps"
            className="mb-4 flex min-h-12 items-center justify-center rounded-lg bg-accent px-4 text-base font-medium text-accent-fg lg:hidden"
          >
            Jump to step 1
          </a>
        )}
        <p className="text-base leading-relaxed text-fg">{tieShapeBlurb(shape)}</p>
        {/* The lesson subtitle displaced the summary on these pages; keep it. */}
        {dressFormPractice && <p className="mt-3 text-base leading-relaxed text-muted">{tie.summary}</p>}
        <p className="mt-3 text-base leading-relaxed text-muted">{tie.why}</p>
      </section>

      {instructor && <InstructorPrepCard tieName={tie.name} className="lg:hidden" />}

      <BeforeYouStart propOnly={shape !== "guided"} className="lg:hidden" />

      {!isDesktop && coachPanel}

      <div className="rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-base leading-relaxed text-warn">
        <p>
          These steps teach words and patterns. They are not permission to tie a person. Stop any time you feel unsure.
        </p>
        <p className="mt-2">
          Planning estimates, fit rules, diagrams, and checklists are not safety clearance. Consent
          and symptoms can change at any moment; pause and release for concern or uncertainty.
        </p>
      </div>

      </details>
      {!limitsAgreed && (
        <section className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-5 sm:px-5">
          <h3 className="font-display text-xl text-fg">This tie waits for a yes</h3>
          <p className="mt-2 text-base leading-relaxed text-muted">
            {tie.name} goes on a person, so its steps stay closed until the limit it touches is
            agreed on the negotiation page — by both of you, before any rope.
          </p>
          <ul className="mt-3 space-y-1.5">
            {missingLimits.map((limit) => (
              <li key={limit.id} className="flex items-center gap-2 text-base text-fg">
                <span className="size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
                {limit.label}
              </li>
            ))}
          </ul>
          <Link
            to="/negotiate"
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/10 px-4 py-2 font-medium text-accent transition-colors hover:border-accent"
          >
            Open the negotiation page
            <span aria-hidden>→</span>
          </Link>
          <Link to="/boundaries" className="mt-3 block text-sm text-accent underline">
            Or fill in the boundaries checklist together
          </Link>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            The safety notes, stop conditions, and aftercare below stay readable either way.
          </p>
        </section>
      )}

      {limitsAgreed && <>
          <div id="steps" className="scroll-mt-20" aria-hidden />
          <StepProgress step={renderStep} total={tie.steps.length} />

          {!stepAgreed ? (
            <section className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-5 sm:px-5">
              <h3 className="font-display text-xl text-fg">
                Step {step + 1} waits for its own yes
              </h3>
              <p className="mt-2 text-base leading-relaxed text-muted">
                {s.title.replace(/^\d+\s*·\s*/u, "")} needs a limit the rest of this tie did not
                cover. Skip it and the tie still works; the next step carries on from here.
              </p>
              <ul className="mt-3 space-y-1.5">
                {missingStep.map((limit) => (
                  <li key={limit.id} className="flex items-center gap-2 text-base text-fg">
                    <span className="size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
                    {limit.label}
                  </li>
                ))}
              </ul>
              <Link
                to="/negotiate"
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-accent/50 bg-accent/10 px-4 py-2 font-medium text-accent transition-colors hover:border-accent"
              >
                Open the negotiation page
                <span aria-hidden>→</span>
              </Link>
            </section>
          ) : (
          <StepCard
            index={renderStep}
            total={tie.steps.length}
            title={s.title}
            stepGoal={s.goal}
            doText={s.rigger}
            checkText={s.check}
            doBullets={s.riggerBullets}
            checkBullets={s.checkBullets}
            speak={s.speak}
            voiceLabel={voiceLabel}
            confirm={confirm}
            onConfirmChange={setConfirm}
            requireConfirm={mustConfirm}
            media={stepFigure}
            onSpeak={() => void playCoachVoice(s.speak, cloudVoice, { reviewed: true })}
          />
          )}

          <aside className="rounded-lg border border-border bg-surface px-4 py-4 sm:px-5">
            <h3 className="text-base font-medium text-fg">Remember</h3>
            <ul className="mt-2 space-y-2">
              {bottomLines.map((line) => (
                <li key={line} className="flex gap-2 text-base leading-relaxed text-muted">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-subtle" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
          </aside>

          <StepNav
            step={renderStep}
            total={tie.steps.length}
            onBack={() => setStep((n) => n - 1)}
            onNext={goNext}
            nextLabel={stepAgreed ? "Next section" : "Skip this step"}
            canAdvance={!stepAgreed || !mustConfirm || (confirm.didDo && confirm.didCheck)}
          />
          <StepFilmstrip steps={tie.steps} active={renderStep} onSelect={(i) => setStep((current) => (mustConfirm && i > current ? current : i))} />
        </>}

      <StopStrip items={tie.stop} className="mt-4 rounded-xl border border-danger/20 bg-danger/5 p-5" />

      {tie.mistakes.length > 0 && (
        <section className="mt-8">
          <h3 className="font-display text-2xl">Common mistakes</h3>
          <ul className="mt-3 space-y-3">
            {tie.mistakes.map((m) => (
              <li key={m.title} className="rounded-lg border border-border bg-surface px-4 py-3">
                <p className="text-base font-medium">{m.title}</p>
                <p className="mt-1 text-base leading-relaxed text-muted">{m.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h3 className="font-display text-2xl">Aftercare</h3>
        <p className="mt-3 text-base leading-relaxed text-muted">{tie.aftercare}</p>
      </section>

      {tie.knots.length > 0 && (
        <section className="mt-8">
          <h3 className="font-display text-2xl">Knots to learn first</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {tie.knots.map((k) => (
              <Link
                key={k}
                to="/knot/$slug"
                params={{ slug: k }}
                className="rounded-full border border-border px-3 py-1.5 text-sm text-muted hover:text-fg"
              >
                {getKnot(k)?.name ?? k}
              </Link>
            ))}
          </div>
        </section>
      )}

      {tie.minutes[1] === 0 ? (
        <Button className="mt-8 w-full sm:w-auto" disabled>
          Instructor route · Studio unavailable
        </Button>
      ) : (
        <Button asChild className="mt-8 w-full sm:w-auto">
          <Link to="/studio" search={{ tie: tie.slug, step }}>
            Open limited observation—not coaching
          </Link>
        </Button>
      )}
    </AcademyShell>
  );
}
