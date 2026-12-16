import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TIES } from "@/lib/kb";
import { useJournal, type JournalEntry, type Reflection } from "@/lib/stores/journal";
import { persistFailureFor } from "@/lib/stores/persist";

export const REFLECTION_FIELDS = [
  ["partnerA", "Partner A — how it felt"],
  ["partnerB", "Partner B — how it felt"],
  ["aftercareGiven", "Aftercare given"],
  ["aftercareNeeded", "Aftercare still needed"],
  ["followUp", "Follow-up for next time"],
] as const;

export function ReflectionForm({ entry, tie, sessionId, onSaved, onCancel }: {
  entry?: JournalEntry; tie?: string; sessionId?: string;
  onSaved: (sessionId?: string) => void; onCancel: () => void;
}) {
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [tieSlug, setTieSlug] = useState(entry ? entry.tieSlug ?? "" : tie ?? "");
  const [reflection, setReflection] = useState<Reflection>(entry?.reflection ?? {
    partnerA: "", partnerB: "", aftercareGiven: "", aftercareNeeded: "", followUp: "", sessionId,
  });
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState<string | undefined>();
  const [revision, setRevision] = useState(entry?.updatedAt ?? entry?.at ?? 0);
  return (
    <form aria-label={entry ? "Edit reflection" : "Add reflection"}
      onChange={() => setError((current) => current === "Write at least one reflection before saving." ? "" : current)}
      className="mt-6 space-y-4 rounded-lg border border-border bg-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const store = useJournal.getState();
          const input = { notes, tieSlug, reflection };
          let id = entry?.id ?? savedId;
          if (id) {
            if (!store.updateReflection(id, revision, input)) {
              setError("This reflection changed or was deleted in another tab. Your draft is still here. Cancel and reopen the latest entry before editing.");
              return;
            }
          } else {
            id = store.addReflection(input);
            setSavedId(id);
          }
          setRevision(useJournal.getState().entries.find((row) => row.id === id)?.updatedAt ?? 0);
          if (persistFailureFor("knotty-journal")) {
            setError("Your reflection is only in this tab's memory: browser storage could not save it. Keep this tab open and export a backup before leaving.");
            return;
          }
          onSaved(reflection.sessionId);
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save reflection."); }
      }}>
      <h2 className="font-display text-2xl">{entry ? "Edit reflection" : "Add reflection"}</h2>
      <p className="text-sm text-muted">Share only what each person wants remembered. All fields are optional; write at least one note. Local-only, unencrypted browser storage.</p>
      <label className="block text-sm">Practice notes
        <textarea className="mt-1 min-h-24 w-full rounded-md border border-border bg-elevated p-3" maxLength={400}
          value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {REFLECTION_FIELDS.map(([key, label]) => <label key={key} className="block text-sm">{label}
        <textarea className="mt-1 min-h-20 w-full rounded-md border border-border bg-elevated p-3" maxLength={400}
          value={reflection[key]} onChange={(e) => setReflection({ ...reflection, [key]: e.target.value })} />
      </label>)}
      <label className="block text-sm">Optional tie
        <select className="mt-1 min-h-11 w-full rounded-md border border-border bg-elevated px-3"
          value={tieSlug} onChange={(e) => setTieSlug(e.target.value)}>
          <option value="">No tie linked</option>
          {TIES.map((tie) => <option key={tie.slug} value={tie.slug}>{tie.name}</option>)}
        </select>
      </label>
      {(entry?.reflection?.sessionId || sessionId) && <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" checked={Boolean(reflection.sessionId)} onChange={(e) => setReflection({
          ...reflection, sessionId: e.target.checked ? entry?.reflection?.sessionId ?? sessionId : undefined,
        })} />Link to this session
      </label>}
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Save reflection</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
