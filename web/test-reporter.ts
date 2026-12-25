// Prints only what failed, then the totals: the gate keeps the last lines of output.
const line = (e: { message?: string }) => String(e?.message ?? e).replace(/\x1b\[[0-9;]*m/g, "").split("\n")[0].slice(0, 200);

export default class FailuresOnly {
  onTestRunEnd(modules: readonly any[], unhandled: readonly any[] = []) {
    const bad: string[] = [];
    let passed = 0;
    for (const m of modules) {
      const file = m.relativeModuleId;
      for (const e of m.errors()) bad.push(`FAILED ${file} :: ${line(e)}`);
      for (const s of m.children.allSuites()) for (const e of s.errors()) bad.push(`FAILED ${file} :: ${s.fullName} :: ${line(e)}`);
      for (const t of m.children.allTests()) {
        const r = t.result();
        if (r.state === "passed") passed++;
        if (r.state === "failed") bad.push(`FAILED ${file} :: ${t.fullName} :: ${line(r.errors?.[0])}`);
      }
    }
    for (const e of unhandled) bad.push(`UNHANDLED ${line(e)}`);
    console.log([...bad.slice(0, 12), `${bad.length} failed, ${passed} passed`].join("\n"));
  }
}
