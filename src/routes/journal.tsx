import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DeleteButton } from "@/components/confirm-button";
import { JournalBackupPanel } from "@/components/journal-backup";
import { SourceEvidence } from "@/components/source-evidence";
import { ReflectionForm, REFLECTION_FIELDS } from "@/components/reflection-form";
import { useTonight } from "@/lib/stores/tonight";
import { getTie } from "@/lib/kb";
import { purgeLegacyStills, useJournal, type JournalEntry } from "@/lib/stores/journal";

export const Route = createFileRoute("/journal")({
  ssr: false,
  validateSearch: (raw: Record<string, unknown>): { reflection?: boolean; tie?: string; session?: string } => ({
    reflection: raw.reflection === true || raw.reflection === "true" || undefined,
    tie: typeof raw.tie === "string" ? raw.tie.slice(0, 100) : undefined,
    session: typeof raw.session === "string" ? raw.session.slice(0, 100) : undefined,
  }),
  component: JournalPage,
});

function JournalPage() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const tonight = useTonight((s) => s.tonight);
  const [editing, setEditing] = useState<JournalEntry | "new" | null>(search.reflection ? "new" : null);
  const [reflectionStatus, setReflectionStatus] = useState("");
  const entries = useJournal((s) => s.entries);
  const remove = useJournal((s) => s.remove);
  const [purgeStatus, setPurgeStatus] = useState<string | null>(null);
  const [plainStatus, setPlainStatus] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <p className="text-xs uppercase tracking-[0.22em] text-muted">Log</p>
      <h1 className="mt-2 font-display text-4xl">Journal</h1>
      <p className="mt-3 text-sm text-muted">
        Reflections and self-reported reviews are stored unencrypted in this browser's site storage. Captures are never
        stored by current versions. Anyone with this browser profile may be able to read the notes;
        export only with the adults' agreed output scope.
      </p>
      {!editing && <Button className="mt-6" onClick={() => { setEditing("new"); setReflectionStatus(""); }}>Add reflection</Button>}
      {editing && <ReflectionForm key={editing === "new" ? "new" : editing.id} entry={editing === "new" ? undefined : editing}
        tie={search.tie} sessionId={search.session ?? tonight?.id}
        onSaved={(id) => { if (id) useTonight.getState().finish(id); setEditing(null); setReflectionStatus("Reflection saved on this device."); void navigate({ search: {}, replace: true }); }}
        onCancel={() => { setEditing(null); void navigate({ search: {}, replace: true }); }} />}
      {reflectionStatus && <p role="status" className="mt-3 text-sm text-muted">{reflectionStatus}</p>}
      {entries.length === 0 && <p className="mt-6 text-sm text-muted">Your first reflection starts here. Remember what felt good, what each partner needs, and what to change next time.</p>}
      <details className="mt-8 rounded-lg border border-border p-4">
      <summary className="cursor-pointer text-sm text-muted">Backups &amp; legacy storage</summary>
      <Button
        variant="outline"
        className="mt-4"
        onClick={() => {
          setPurgeStatus("Deleting legacy stills…");
          void purgeLegacyStills().then(
            () => setPurgeStatus("Legacy still storage deleted."),
            (error) => setPurgeStatus(error instanceof Error ? error.message : "Could not delete legacy stills."),
          );
        }}
      >
        Delete legacy stored stills
      </Button>
      {purgeStatus && <p className="mt-2 text-xs text-muted" role="status">{purgeStatus}</p>}
      <JournalBackupPanel />
      {entries.length > 0 && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 px-0"
            onClick={() => {
              try {
                const blob = new Blob([JSON.stringify(entries, null, 2)], {
                  type: "application/json",
                });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "knotty-journal.json";
                a.click();
                window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                setPlainStatus("Saved knotty-journal.json — readable by anyone who opens it.");
              } catch {
                setPlainStatus("This browser would not save the readable copy.");
              }
            }}
          >
            Export a readable copy (cannot be restored)
          </Button>
          <p className="text-xs text-subtle">
            Plain JSON for reading or printing. Restore only accepts the encrypted backup above.
          </p>
          {plainStatus && (
            <p className="mt-1 text-xs text-muted" role="status">
              {plainStatus}
            </p>
          )}
        </>
      )}
      </details>
      {entries.length > 0 && (
        <ul className="mt-8 space-y-3">
          {entries.map((e) => (
            <li key={e.id} className="rounded-lg border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-2xl">{e.reflection ? "Reflection" : e.review?.lesson.name ?? getTie(e.tieSlug ?? "")?.name ?? "Freeform"}</p>
                <DeleteButton
                  label={`Delete journal entry from ${new Date(e.at).toLocaleString()}`}
                  onConfirm={() => remove(e.id)}
                />
              </div>
              <p className="text-xs text-subtle">
                {/* A capture-and-stop rounds to zero minutes, and "0 min" read
                    as an empty or failed entry rather than a short one. */}
                {new Date(e.at).toLocaleString()} ·{" "}
                {e.reflection ? getTie(e.tieSlug ?? "")?.name ?? "No tie linked" : e.minutes === 0 ? "under a minute" : `${e.minutes} min`}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-fg">{e.notes}</p>
              {e.reflection && <>
                <dl className="mt-3 space-y-3">{REFLECTION_FIELDS.map(([key, label]) => e.reflection?.[key] ? <div key={key}><dt className="text-xs text-muted">{label}</dt><dd className="whitespace-pre-wrap text-sm">{e.reflection[key]}</dd></div> : null)}</dl>
                {e.reflection.sessionId && <p className="mt-3 break-all text-xs text-subtle">Session: {e.reflection.sessionId}</p>}
                <Button variant="outline" className="mt-3" onClick={() => { setEditing(e); setReflectionStatus(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit reflection</Button>
              </>}
              {!e.reflection && <p className="mt-1 text-xs text-muted">
                Disposition: {String(e.disposition ?? "legacy_entry_no_disposition").replaceAll("_", " ")}
              </p>}
              {e.flags.length > 0 && (
                <p className="mt-1 text-xs text-warn">{e.flags.join(" · ")}</p>
              )}
              {Array.isArray(e.limitations) && e.limitations.length > 0 && (
                <p className="mt-1 text-xs text-subtle">{e.limitations[0]}</p>
              )}
              <div className="mt-2">
                {e.review && <details className="my-3 rounded-md border border-border p-3"><summary className="cursor-pointer">Self-reported guided review — step {e.review.stepIndex + 1}</summary><p className="mt-2">{e.review.stepTitle}. Not camera validation or safety clearance.</p><ul className="mt-3 space-y-2">{e.review.questions.map((q) => <li key={q.id}>{q.text}: <strong>{e.review?.answers[q.id]?.replaceAll("_", " ")}</strong></li>)}</ul></details>}
                <SourceEvidence sourceIds={e.sourceIds} />
              </div>
              {e.tieSlug && (
                <Button asChild variant="ghost" size="sm" className="mt-2 px-0">
                  <Link to="/tie/$slug" params={{ slug: e.tieSlug }}>
                    Open tie
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
