import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { LearnMediaPanel } from "@/components/learn/learn-media";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  AcademyCoachPanel,
  AcademyShell,
  BeforeYouStart,
  StepCard,
  StepFilmstrip,
  StepNav,
  StepProgress,
  StopStrip,
  emptyStepConfirm,
  type StepConfirm,
} from "@/components/learn";
import { getAcademyKnot, getTie, isFoundationKnot } from "@/lib/kb";
import { CUT_RULE, OBJECT_RELEASE_RULE, RECOGNITION_RELEASE_RULE } from "@/lib/kb/release";
import { nyxPoseForKnotStep } from "@/lib/learn/nyx-model";
import { knotStepVoiceInput } from "@/lib/learn/voice-script";
import { coachVoiceLabel } from "@/lib/voice/coach-profile";
import { useLearnProgress } from "@/lib/stores/learn-progress";
import { useSettings } from "@/lib/stores/settings";
import { playCoachVoice } from "@/lib/voice/play";

export const Route = createFileRoute("/knot/$slug")({
  beforeLoad: async ({ params }) => {
    const { getAcademyKnot } = await import("@/lib/kb");
    if (!getAcademyKnot(params.slug)) throw notFound();
  },
  notFoundComponent: () => (
    <section className="px-5 py-16 text-muted">
      <h1 className="mb-3 font-display text-3xl text-fg">Knot not found</h1>
      <Link to="/knots" className="underline">Knots</Link>
    </section>
  ),
  component: KnotPage,
});

function KnotPage() {
  const { slug } = Route.useParams();
  // Memoized like the tie page: getAcademyKnot builds a fresh object per
  // call, and an unmemoized value re-ran the setLast effect — a persisted
  // store write — on every render of the page.
  const knot = useMemo(() => getAcademyKnot(slug), [slug]);
  const cloudVoice = useSettings((settings) => settings.voice);
  const markStepComplete = useLearnProgress((s) => s.markStepComplete);
  const setLast = useLearnProgress((s) => s.setLast);
  const [step, setStep] = useState(0);
  const [confirm, setConfirm] = useState<StepConfirm>(emptyStepConfirm);

  useEffect(() => {
    setConfirm(emptyStepConfirm());
  }, [step]);

  useEffect(() => {
    if (knot) setLast({ kind: "knot", slug, step });
  }, [knot, slug, step, setLast]);

  if (!knot) {
    throw notFound();
  }

  const s = knot.steps[step]!;
  const foundation = isFoundationKnot(slug);
  const voiceLabel = coachVoiceLabel(cloudVoice);
  // Shared builder, not an inline literal: the server's reviewed-speech
  // allowlist composes the same narration through this function, and a page
  // that drifts by one word loses cloud voice for every step.
  const voiceStep = knotStepVoiceInput(s, step, knot.steps.length);

  function goNext() {
    markStepComplete("knot", slug, step);
    setStep((n) => n + 1);
  }

  return (
    <AcademyShell
      backTo={foundation ? "/learn" : "/knots"}
      backLabel={foundation ? "Learn" : "Knots"}
      eyebrow={knot.jp}
      title={knot.name}
      subtitle={
        // The catalog summary carries the entry's scope — "not a lock, backup,
        // or component for body restraint" — and the foundation lesson used to
        // replace it wholesale, so the six knots the app actually teaches were
        // the six whose framing the reader never saw. Keep both.
        foundation ? `${knot.summary} Practice on a post or chair leg — one step at a time.` : knot.summary
      }
      goal={knot.goal}
      badges={
        <>
          {foundation && <Badge className="border-accent/30 bg-accent/10 text-accent">Easy-read lesson</Badge>}
          <Badge>{knot.cinches ? "Cinches" : "Does not cinch"}</Badge>
        </>
      }
      sidebar={
        <div className="hidden space-y-4 lg:block">
          <BeforeYouStart />
          <AcademyCoachPanel
            voice={voiceStep}
            cloudVoice={cloudVoice}
            media={s.media}
            stepIndex={step}
            showCamera={foundation}
            nyxPose={nyxPoseForKnotStep(slug, step)}
            knotSlug={slug}
          />
        </div>
      }
      footer={
        knot.usedIn.length > 0 ? (
          <div>
            <h3 className="font-display text-2xl">Used in these ties</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {knot.usedIn.map((tieSlug) => (
                <Link
                  key={tieSlug}
                  to="/tie/$slug"
                  params={{ slug: tieSlug }}
                  className="rounded-full border border-border px-3 py-1 text-sm text-muted hover:text-fg"
                >
                  {getTie(tieSlug)?.name ?? tieSlug}
                </Link>
              ))}
            </div>
          </div>
        ) : undefined
      }
    >
      <details className="lg:hidden rounded-lg border border-border p-4">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted">Preparation, safety &amp; supporting media</summary>
      <BeforeYouStart className="lg:hidden" />

      <div className="lg:hidden">
        <AcademyCoachPanel
          voice={voiceStep}
          cloudVoice={cloudVoice}
          media={s.media}
          stepIndex={step}
          showCamera={foundation}
          nyxPose={nyxPoseForKnotStep(slug, step)}
          knotSlug={slug}
        />
      </div>
      </details>
      <StepProgress step={step} total={knot.steps.length} />

      <StepCard
        media={<LearnMediaPanel media={(s.media ?? []).filter((m) => m.kind !== "video")} animateDiagram={false} />}
        index={step}
        total={knot.steps.length}
        title={s.title}
        doText={s.do ?? s.body}
        checkText={
          s.check ??
          "Nothing to check off here: this entry is for recognising the knot, not for clearing your own tying of it."
        }
        doBullets={s.doBullets}
        checkBullets={s.checkBullets}
        speak={s.speak}
        voiceLabel={voiceLabel}
        confirm={confirm}
        onConfirmChange={setConfirm}
        requireConfirm={foundation}
        onSpeak={() => void playCoachVoice(s.speak, cloudVoice, { reviewed: true })}
      />

      <StepNav
        step={step}
        total={knot.steps.length}
        onBack={() => setStep((n) => n - 1)}
        onNext={goNext}
        canAdvance={!foundation || (confirm.didDo && confirm.didCheck)}
      />
      <StepFilmstrip steps={knot.steps} active={step} onSelect={setStep} />

      <StopStrip items={knot.watch} className="mt-4 rounded-xl border border-danger/20 bg-danger/5 p-5" />

      <section className="mt-8">
        <h3 className="font-display text-2xl">Taking it off</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-6 text-base leading-relaxed text-muted">
          {knot.release.untie.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ol>
        <p className="mt-4 text-base leading-relaxed text-muted">{knot.release.cut}</p>
        {knot.release.context === "body" ? (
          <div className="mt-5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-5 sm:px-5">
            <h4 className="font-display text-xl text-danger">{CUT_RULE.title}</h4>
            <h5 className="mt-5 text-sm font-semibold uppercase tracking-wide text-danger">
              Any one of these means cut
            </h5>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-base leading-relaxed text-muted">
              {CUT_RULE.when.map((trigger) => (
                <li key={trigger}>{trigger}</li>
              ))}
            </ul>
            <h5 className="mt-5 text-sm font-semibold uppercase tracking-wide text-danger">How to cut</h5>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-base leading-relaxed text-muted">
              {CUT_RULE.how.map((action) => (
                <li key={action}>{action}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-border-strong bg-elevated px-4 py-5 sm:px-5">
            <h4 className="font-display text-xl text-fg">
              {(knot.release.context === "object"
                ? OBJECT_RELEASE_RULE
                : RECOGNITION_RELEASE_RULE
              ).title}
            </h4>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-relaxed text-muted">
              {(knot.release.context === "object"
                ? OBJECT_RELEASE_RULE
                : RECOGNITION_RELEASE_RULE
              ).points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {knot.mistakes.length > 0 && (
        <section className="mt-8">
          <h3 className="font-display text-2xl">Common mistakes</h3>
          <ul className="mt-3 space-y-3">
            {knot.mistakes.map((m) => (
              <li key={m.title} className="rounded-lg border border-border bg-surface px-4 py-3">
                <p className="text-base font-medium">{m.title}</p>
                <p className="mt-1 text-base leading-relaxed text-muted">{m.body}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AcademyShell>
  );
}
