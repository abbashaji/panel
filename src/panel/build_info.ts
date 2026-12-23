// What is deployed: the plain vars BUILD_* that the deploy scripts pass with `wrangler deploy --var`.

export interface BuildInfo {
  version: string | null;
  commit: string | null;
  built_at: string | null;
  repo: string | null;
}

/** A var that is unset or empty is null. */
export function buildInfo(env: object): BuildInfo {
  const vars = env as Record<string, unknown>;
  const read = (name: string): string | null => {
    const v = vars[name];
    return typeof v === "string" && v !== "" ? v : null;
  };
  return { version: read("BUILD_VERSION"), commit: read("BUILD_COMMIT"), built_at: read("BUILD_TIME"), repo: read("BUILD_REPO") };
}
