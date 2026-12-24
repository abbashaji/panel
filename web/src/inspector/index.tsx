import { useState } from "react";
import { usePanel } from "../core/store";
import type { PanelCell } from "../core/types";
import { CellDetails, MultiSummary } from "./CellDetails";
import ReleaseDialog, { type AdminAction } from "./ReleaseDialog";

/** Right panel (320 px): details and admin actions for the selected cell(s). */
export default function Inspector() {
  const { state, selection } = usePanel();
  const [dialog, setDialog] = useState<{ action: AdminAction; id: string } | null>(null);

  const cells = state?.cells ?? [];
  const picked = selection.map((id) => cells.find((c) => c.id === id)).filter((c): c is PanelCell => c !== undefined);

  let body;
  if (!state || picked.length === 0) {
    body = <p className="m-0 text-[12.5px] font-medium text-[var(--muted-3)]">Select a cell to see its details.</p>;
  } else if (picked.length > 1) {
    body = <MultiSummary cells={picked} />;
  } else {
    body = <CellDetails cell={picked[0]} repo={state.repo} healLog={state.healLog} onAdmin={(action) => setDialog({ action, id: picked[0].id })} />;
  }

  return (
    <section aria-label="Inspector" className="h-full overflow-y-auto text-[var(--text)]">
      {body}
      <ReleaseDialog action={dialog?.action ?? "release"} cellId={dialog?.id ?? null} onClose={() => setDialog(null)} />
    </section>
  );
}
