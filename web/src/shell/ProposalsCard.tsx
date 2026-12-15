import { useState } from "react";
import { usePanel } from "../core/store";
import type { ProposalView } from "../core/types";
import PublishProposalDialog from "./PublishProposalDialog";

const STATUS_LABEL: Record<ProposalView["status"], string> = {
  proposed: "Proposed",
  published: "Published",
  partial: "Partially published",
};

/** Lists the proposals of the state. A proposed one shows its cells and a Publish button; published and partial ones are shown quietly. Hidden when there are none. */
export default function ProposalsCard() {
  const { state } = usePanel();
  // the proposal as it was shown when Publish was clicked; the dialog publishes exactly this tree sha
  const [reviewing, setReviewing] = useState<ProposalView | null>(null);
  const proposals = state?.proposals ?? [];
  if (proposals.length === 0) return null;

  return (
    <section
      aria-label="Proposals"
      className="max-h-[60vh] w-[340px] max-w-full overflow-y-auto rounded-xl p-3"
      style={{ background: "var(--surface)", border: "1px solid var(--raised-border)", font: "500 12.5px var(--font-sans)" }}
    >
      <h2 className="m-0 mb-2" style={{ font: "700 13px var(--font-sans)" }}>
        Proposals
      </h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {proposals.map((p) => (
          <li key={p.wave}>
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" style={{ font: "600 12.5px var(--font-sans)", color: p.status === "proposed" ? undefined : "var(--muted)" }}>
                {p.title}
              </span>
              <span style={{ color: "var(--muted)", font: "500 12px var(--font-sans)" }}>{STATUS_LABEL[p.status]}</span>
            </div>
            {p.status === "proposed" && (
              <>
                <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
                  {p.cells.map((c) => (
                    <li key={c.id} style={{ color: "var(--muted)" }}>
                      <span className="mono">{c.id}</span> {c.title}
                      <span className="block text-[11.5px]">depends on: {c.after.length > 0 ? c.after.join(", ") : "none"}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => setReviewing(p)}
                  className="mt-2"
                  style={{ height: 28, padding: "0 10px", borderRadius: 7, font: "600 12px var(--font-sans)", background: "var(--accent)", color: "#06142B" }}
                >
                  Publish
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <PublishProposalDialog proposal={reviewing} onClose={() => setReviewing(null)} />
    </section>
  );
}
