// plan_bundle.ts
//
// Pure parser and validator for plan bundles, plans/W-NNN.yaml (design brief 4.5 and 5). No I/O.

import { parse as parseYaml } from "yaml";
import { DEFAULT_PROTECTED, loadCells, loadConfig, mayOverlap, pyRepr, slist, validate, type Cell } from "./plan.ts";

export interface Plan {
  id: string;
  intent: string;
  continues: boolean;
  assumes: string[];
  cells: Cell[];
}

export interface PlanContext {
  existingCells: Record<string, Cell>;
  acceptedIds: string[];
  /** Protected and approved paths. */
  protectedPaths: string[];
  maxWaveCells: number;
  firstCellId: string;
}

export type ParseResult = { ok: true; plan: Plan } | { ok: false; errors: string[] };

const PATH_RE = /^plans\/(W-\d{3,})\.yaml$/;

function isMapping(v: unknown): v is Record<string, any> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function parsePlan(path: string, text: string): ParseResult {
  const stem = PATH_RE.exec(path)?.[1];
  if (!stem) return { ok: false, errors: [`${path}: a plan must be plans/W-NNN.yaml`] };

  // loadCells gives the same YAML reading as published cells; it replaces the top-level id, so read that apart.
  const name = "C-plan.yaml";
  const loaded = loadCells({ [name]: text });
  const data = loaded.cells["C-plan"];
  if (!data) return { ok: false, errors: loaded.errors.map((e) => e.replace(name, path)) };
  const id: unknown = (parseYaml(text, { version: "1.1" }) as Record<string, unknown>).id;

  const errors: string[] = [];
  const bad = (msg: string) => errors.push(`${path}: ${msg}`);
  const { kind, intent, continues, assumes, cells } = data;
  if (id !== stem) bad(`id ${pyRepr(id)} must equal file name ${pyRepr(stem)}`);
  if (kind !== "plan") bad("kind must be 'plan'");
  if (typeof intent !== "string" || !intent.trim()) bad("missing 'intent'");
  if (typeof continues !== "boolean") bad("'continues' must be true or false");
  if (!Array.isArray(assumes) || !assumes.every((a) => typeof a === "string")) {
    bad("'assumes' must be a list of strings (use [] for none)");
  }
  if (!Array.isArray(cells) || cells.length === 0) {
    bad("'cells' must be a non-empty list");
  } else {
    const seen = new Set<string>();
    cells.forEach((c: unknown, n: number) => {
      if (!isMapping(c) || typeof c.id !== "string" || !c.id) bad(`cells[${n}] must be a mapping with an id`);
      else if (seen.has(c.id)) bad(`cells[${n}]: duplicate id ${pyRepr(c.id)}`);
      else seen.add(c.id);
    });
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, plan: { id: stem, intent, continues, assumes, cells } };
}

export function validatePlan(plan: Plan, ctx: PlanContext): string[] {
  const errors: string[] = [];
  if (plan.cells.length > ctx.maxWaveCells) {
    errors.push(`${plan.id}: ${plan.cells.length} cells exceeds max_wave_cells=${ctx.maxWaveCells}`);
  }
  for (const a of plan.assumes) {
    if (!ctx.acceptedIds.includes(a)) errors.push(`${plan.id}: assumes ${pyRepr(a)}, which is not accepted`);
  }

  const first = Number(ctx.firstCellId.slice(2));
  const all: Record<string, Cell> = { ...ctx.existingCells };
  // The default protected paths are already checked by validate().
  const extra = ctx.protectedPaths.filter((p) => !DEFAULT_PROTECTED.includes(p));
  plan.cells.forEach((cell, n) => {
    const want = `C-${String(first + n).padStart(3, "0")}`;
    if (cell.id !== want) errors.push(`${cell.id}: expected id ${want} (ids are consecutive from ${ctx.firstCellId})`);
    if (Object.hasOwn(ctx.existingCells, cell.id)) errors.push(`${cell.id}: id already exists`);
    all[cell.id] = cell;
    // goal, outputs and acceptance are required by validate(); read is required only of planned cells.
    if (slist(cell, "read").length === 0) errors.push(`${cell.id}: missing 'read'`);
    for (const path of slist(cell, "allowed_paths")) {
      const hit = extra.find((p) => mayOverlap(path, p));
      if (hit) errors.push(`${cell.id}: allowed path ${pyRepr(path)} touches protected path ${pyRepr(hit)}`);
    }
  });

  errors.push(...validate(all, loadConfig(null).cfg).errors);
  return errors;
}
