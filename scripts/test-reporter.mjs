// Prints only what failed. The gate keeps the last lines of output, so failures and totals go last.
export default async function* (source) {
  const bad = [], err = {}; let pass = 0;
  for await (const e of source) {
    const d = e.data ?? {};
    if (e.type === 'test:stderr') { (err[String(d.file).split('/').slice(-2).join('/')] ??= []).push(d.message); continue; }
    if (e.type === 'test:pass') pass++;
    if (e.type !== 'test:fail' || d.details?.error?.failureType === 'subtestsFailed') continue;
    const x = d.details.error;
    const file = d.file?.split('/').slice(-2).join('/');
    let why = String(x.cause?.message ?? x.message).split('\n')[0];
    if (why === 'test failed') why = (err[file] ?? []).join('').split('\n').filter((l) => /Error|Cannot/.test(l))[0] ?? why;
    const vals = typeof x.cause === 'object' && x.cause && 'expected' in x.cause ? ` (got ${JSON.stringify(x.cause.actual)}, want ${JSON.stringify(x.cause.expected)})` : '';
    bad.push(`FAILED ${file} :: ${d.name} :: ${(why + vals).slice(0, 200)}`);
  }
  yield [...bad.slice(0, 12), `${bad.length} failed, ${pass} passed`].join('\n') + '\n';
}
