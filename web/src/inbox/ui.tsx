import type { CSSProperties, ReactNode } from "react";

export type Notify = (msg: string, kind?: "info" | "success" | "error") => void;

export const fieldClass = "w-full rounded-lg border px-3 py-1.5 text-[13px]";
export const fieldStyle: CSSProperties = { background: "var(--surface-2)", borderColor: "var(--border)" };
export const btnClass = "cursor-pointer rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:cursor-default disabled:opacity-40";
export const btnStyle: CSSProperties = { background: "var(--surface-2)", borderColor: "var(--border)" };
export const muted: CSSProperties = { color: "var(--muted)" };

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-5">
      <h3 className="m-0 mb-2 text-[13px] font-bold">{title}</h3>
      {children}
    </section>
  );
}

export function KeyField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return (
    <label className="block text-[12px]">
      {label}
      <input type="password" autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass} style={fieldStyle} />
    </label>
  );
}
