import { ClientOnly, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useTonight, type TonightStage } from "@/lib/stores/tonight";

type TonightNextProps = {
  stage: TonightStage; tieSlug?: string | null; boundaries?: boolean; onContinue?: () => void;
};

export function TonightNext(props: TonightNextProps) {
  return <ClientOnly><TonightNextContent {...props} /></ClientOnly>;
}

function TonightNextContent({ stage, tieSlug, boundaries = false, onContinue }: TonightNextProps) {
  const tonight = useTonight((s) => s.tonight);
  const advance = () => { onContinue?.(); useTonight.getState().advance(stage, tieSlug); };
  const label = boundaries ? "Next: Review boundaries" : `Next: ${stage}`;
  const effectiveTie = tieSlug === undefined ? tonight?.tieSlug : tieSlug || undefined;
  const link = stage === "Reflect"
    ? <Link to="/journal" search={{ reflection: true, tie: effectiveTie, session: tonight?.id }} onClick={advance}>{label}</Link>
    : stage === "Practice"
      ? <Link to="/studio" search={{ tie: effectiveTie }} onClick={advance}>{label}</Link>
      : <Link to={boundaries ? "/boundaries" : stage === "Plan" ? "/plan" : stage === "Negotiate" ? "/conversation" : "/aftercare"} onClick={advance}>{label}</Link>;
  return <section className="mt-10 border-t border-border pt-6" aria-label="Tonight's next step">
    <p className="mb-3 text-sm text-muted">Tonight's session · Your place is saved on this device, not consent or safety clearance.{stage === "Aftercare" && " Release restraint before aftercare."}</p>
    <Button asChild className="min-h-11">{link}</Button>
  </section>;
}
