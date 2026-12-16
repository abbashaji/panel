import type { PanelStatusView } from "../core/types";
import { muted, Section } from "./ui";

function Rows({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 text-[12.5px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt>{k}</dt>
          <dd className="m-0 text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function StatusSection({ status }: { status?: PanelStatusView }) {
  if (!status) return <p style={muted}>The status could not be read.</p>;
  const { cells, proposals, artifacts } = status;
  return (
    <>
      <Section title={`Cells (${cells.total})`}>
        <Rows rows={Object.entries(cells.by_state)} />
      </Section>
      <Section title={`Proposals (${proposals.total})`}>
        <Rows rows={proposals.waves.map((w) => [w.wave, w.status])} />
      </Section>
      <Section title={`Artifacts (${artifacts.total})`}>
        <Rows rows={Object.entries(artifacts.by_kind).map(([k, n]) => [k, `${n.proposed} proposed, ${n.accepted} accepted`])} />
      </Section>
      <Section title="Decisions">
        <Rows rows={status.decisions_in_force.map((d) => [d.id, d.rule])} />
        {status.decisions_unread.length > 0 && <p className="text-[12px]">Unread: {status.decisions_unread.join(", ")}</p>}
      </Section>
      <Section title="Gate">
        <p className="m-0 text-[12.5px]">{status.pending_gate} changed gate files</p>
      </Section>
    </>
  );
}
