import { useEffect, useState } from "react";
import { usePanel } from "../core/store";
import ReleaseDialog from "./ReleaseDialog";

/** Owns actions.requestRelease and its confirm dialog, so both work while the right panel is hidden. */
export default function ReleaseHost() {
  const { registerActions } = usePanel();
  const [id, setId] = useState<string | null>(null);

  useEffect(() => registerActions({ requestRelease: (cellId) => setId(cellId) }), [registerActions]);

  return (
    <div className="contents text-[#E8ECF5]">
      <ReleaseDialog action="release" cellId={id} onClose={() => setId(null)} />
    </div>
  );
}
