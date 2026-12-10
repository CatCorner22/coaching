import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, Heart, BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MiniTie } from "@/components/rope-figure";
import { SEQUENCES, TIES, kbStats } from "@/lib/kb";
import { MORE } from "@/lib/nav";
import { tieShape, tieShapeLabel, tieThumbnailStep } from "@/lib/kb/tie-factories";
import { TONIGHT_STAGES, useTonight } from "@/lib/stores/tonight";
import { hasLinkedReflection, useJournal } from "@/lib/stores/journal";
import { useLearnProgress } from "@/lib/stores/learn-progress";
import { useSession } from "@/lib/stores/session";

export const Route = createFileRoute("/")({ ssr: false, component: Home });

function Home() {
  const tonight = useTonight((s) => s.tonight);
  const entries = useJournal((s) => s.entries);
  const completed = useLearnProgress((s) => s.completed);
  const startedAt = useSession((s) => s.startedAt);
  const activeLesson = useSession((s) => s.tieSlug ?? s.knotSlug);
  const firstRun = !tonight && !entries.length && !startedAt && !Object.values(completed).some((steps) => steps.length > 0);
  const stage = tonight?.stage ?? (startedAt ? "Practice" : "Plan");
  const label = `Continue: ${stage}`;
  const reflected = hasLinkedReflection(entries, tonight?.id);
  const beginIfNeeded = () => { if (!useTonight.getState().tonight) useTonight.getState().advance(stage); };
  const continuation = stage === "Reflect"
    ? <Link to="/journal" search={{ reflection: !reflected || undefined, tie: tonight?.tieSlug, session: tonight?.id }} onClick={beginIfNeeded}>{label}</Link>
    : stage === "Practice"
      ? <Link to="/studio" search={{ tie: activeLesson ? undefined : tonight?.tieSlug }} onClick={beginIfNeeded}>{label}</Link>
      : <Link to={stage === "Plan" ? "/plan" : stage === "Negotiate" ? "/conversation" : "/aftercare"} onClick={beginIfNeeded}>{label}</Link>;
  const stats = kbStats();
  const featured = TIES.filter((t) =>
    ["single-column", "futomomo", "frog-tie", "mermaid", "karada", "takate-kote"].includes(t.slug),
  );
  return (
    <div>
      <section className="relative isolate overflow-hidden">
        <div className="absolute inset-0 bg-bg" aria-hidden>
            <svg viewBox="0 0 400 300" className="hidden md:block absolute -right-8 top-8 h-[120%] w-auto max-w-[70%] text-rope/25" aria-hidden>
            <path
              d="M80 150 C80 70 160 70 200 150 C240 230 320 230 320 150 C320 70 240 70 200 150 C160 230 80 230 80 150"
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <div className="relative mx-auto max-w-3xl px-5 pb-16 pt-14 md:pt-24">
          <p className="text-xs uppercase tracking-[0.28em] text-muted">Knotty · your private studio</p>
          <h1 className="mt-4 font-display text-5xl leading-[0.95] text-fg md:text-6xl">
            Slow hands.
            <br />
            Sweet tension.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted">
            A rope playground built for two — learn together, plan a scene, open the camera, and run
            guided self-review when you feel like it. Shears close, safewords sacred, aftercare always.
          </p>
          <section aria-label={firstRun ? "Your first practice" : "Tonight's session"} className="mt-6 max-w-lg rounded-xl border border-accent/40 bg-surface p-5">
            <h2 className="font-display text-2xl">{firstRun ? "Rope handling on an empty prop" : "Tonight's session"}</h2>
            <p className="mt-2 text-sm text-muted">{firstRun ? "Your recommended first practice · Learn path, step 2. No person in the rope. Camera optional; nothing is assessed from pixels." : stage === "Reflect" && reflected ? "Reflection saved. Return to your notes or plan a new session." : "Pick up where you left off. A saved stage is a bookmark, never consent or safety clearance."}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-auto min-h-11 whitespace-normal text-center">
                {firstRun ? <Link to="/article/$slug" params={{ slug: "rope-basics" }} onClick={() => useTonight.getState().begin()}>Start our first empty-prop practice</Link> : continuation}
              </Button>
              {tonight && <Button asChild variant="outline"><Link to="/plan" onClick={() => useTonight.getState().begin()}>Start a new session</Link></Button>}
            </div>
          </section>
          {!firstRun && <dl className="mt-10 grid grid-cols-3 gap-4 text-sm">
            <Stat n={stats.ties} l="ties" />
            <Stat n={stats.knots} l="knots" />
            <Stat n={stats.articles} l="articles" />
          </dl>}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-10" aria-labelledby="learning-paths">
        <h2 id="learning-paths" className="font-display text-3xl">New here? Start learning</h2>
        <p className="mt-2 text-sm text-muted">Read together. Practise on an empty prop first. Stop for any concern.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Link to="/learn" hash="start" className="rounded-lg border border-border bg-surface p-5 hover:border-accent">
            <h3 className="font-display text-2xl">Learn shibari</h3>
            <p className="mt-2 text-sm text-muted">One path from rope handling and first knots to single column, double column and a decorative karada.</p>
          </Link>
          <Link to="/article/$slug" params={{ slug: "rope-materials" }} className="rounded-lg border border-border bg-surface p-5 hover:border-accent">
            <h3 className="font-display text-2xl">Rope basics</h3>
            <p className="mt-2 text-sm text-muted">Jute, hemp, cotton or synthetic? Start small. Compare sizes, care and release tools.</p>
          </Link>
          <Link to="/knowledge" className="rounded-lg border border-border bg-surface p-5 hover:border-accent">
            <h3 className="font-display text-2xl">Knowledge base</h3>
            <p className="mt-2 text-sm text-muted">Browse BDSM topics: consent, roles, sensation, risk, health and aftercare.</p>
          </Link>
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-5 py-10">
        <h2 className="mb-1 font-display text-3xl">One session, five stages</h2>
        <p className="mb-4 text-sm text-muted">Plan → Negotiate → Practice → Aftercare → Reflect. Each page leads to the next; you can pause at any time.</p>
        <ol className="grid gap-2 md:grid-cols-5">
          {TONIGHT_STAGES.map((step, n) => (
            <li key={step} aria-current={!firstRun && stage === step ? "step" : undefined}>
              <div className="flex min-h-16 items-start gap-3 rounded-lg border border-border bg-surface p-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-fg">
                  {n + 1}
                </span>
                <span>
                  <span className="block font-display text-xl">{step}</span>
                  {!firstRun && stage === step && <span className="block text-sm text-accent">Your saved place</span>}
                </span>
              </div>
            </li>
          ))}
        </ol>
        <Link to="/learn" hash="start" className="mt-3 inline-block text-sm text-muted underline">
          New to rope? Learn the foundations first
        </Link>
      </section>
      <section className="mx-auto grid max-w-5xl gap-3 px-5 pb-10 md:grid-cols-3">
        <Card
          icon={<Camera className="size-4" />}
          title="Guided practice review"
          body="Compare with the lesson, ask directly, and save your self-reported checks. The optional camera stays a mirror."
        />
        <Card
          icon={<Heart className="size-4" />}
          title="Just the two of you"
          body="One sign-in, one checkbox, then the whole studio is yours — negotiate, plan, check in, and play at your pace."
        />
        <Link to="/learn" hash="start" className="rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong">
          <BookOpen className="size-4 text-accent" aria-hidden />
          <p className="font-display text-2xl">Learn & practice</p>
          <p className="mt-2 text-sm text-muted">Guided ties, foundations, and emergency cards in plain English.</p>
        </Link>
      </section>

      <section className="mx-auto max-w-5xl px-5 pb-8">
        <h2 className="mb-4 font-display text-3xl">Tools</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {MORE.map((x) => (
            <Link
              key={x.to}
              to={x.to}
              className="rounded-lg border border-border bg-surface p-4 hover:border-border-strong"
            >
              <p className="font-display text-2xl">{x.label}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 pb-8">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="font-display text-3xl">Tonight</h2>
          <Link to="/plan" className="text-sm text-muted hover:text-fg">
            Plan
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {SEQUENCES.map((s) => (
            <Link
              key={s.slug}
              to="/plan"
              search={{ seq: s.slug }}
              className="rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong"
            >
              <p className="text-xs uppercase tracking-wide text-muted">Planning outline</p>
              <p className="mt-1 font-display text-2xl">{s.name}</p>
              <p className="mt-2 text-sm text-muted">{s.blurb}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 pb-16">
        <div className="mb-4 flex items-end justify-between"><h2 className="font-display text-3xl">Featured ties</h2><Link to="/library" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg">All ties</Link></div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {featured.map((t) => (
            <Link
              key={t.slug}
              to="/tie/$slug"
              params={{ slug: t.slug }}
              className="flex min-w-0 max-w-full gap-4 overflow-hidden rounded-lg border border-border bg-surface p-3 hover:border-border-strong"
            >
              <MiniTie
                wraps={tieThumbnailStep(t.steps)?.wraps ?? []}
                pose={tieThumbnailStep(t.steps)?.expected.pose}
              />
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <p className="min-w-0 wrap-anywhere font-display text-2xl">{t.name}</p>
                  <Badge className="shrink-0">{t.level}</Badge>
                  {/* Four of the six featured entries are instructor routes;
                      with only a level badge they read as lessons. */}
                  <Badge
                    className="shrink-0"
                    variant={tieShape(t) === "guided" ? "accent" : "default"}
                  >
                    {tieShapeLabel(tieShape(t))}
                  </Badge>
                </div>
                <p className="text-xs text-subtle">{t.jp}</p>
                <p className="mt-2 line-clamp-3 text-sm text-muted">{t.summary}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function Stat({ n, l }: { n: number; l: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-subtle">{l}</dt>
      <dd className="font-display text-3xl tabular-nums">{n}</dd>
    </div>
  );
}

function Card({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <div className="text-muted">{icon}</div>
      <h3 className="mt-3 font-display text-2xl">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}
