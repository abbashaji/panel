#!/usr/bin/env python3
"""Show what changed, since the pinned tag `gate`, in every file the gate executes.

Usage (from the repository root): python3 scripts/gate-diff.py [ref]     (default ref: HEAD)

The gate runs engine/gate.ts, engine/validate_graph.ts and engine/validate_proposal.ts from the tag `gate`.
Those files import others; this script follows the imports at `ref`, so the list is never out of date.
"""
import os, re, subprocess, sys

ref = sys.argv[1] if len(sys.argv) > 1 else "HEAD"
def git(*a):
    return subprocess.run(["git", *a], capture_output=True, text=True, check=False).stdout

tree = set(git("ls-tree", "-r", "--name-only", ref).splitlines())
seen, stack = set(), ["engine/gate.ts", "engine/validate_graph.ts", "engine/validate_proposal.ts"]
while stack:
    f = stack.pop()
    if f in seen or f not in tree:
        continue
    seen.add(f)
    for m in re.finditer(r'from\s+"(\.[^"]+\.ts)"', git("show", f"{ref}:{f}")):
        stack.append(os.path.normpath(os.path.join(os.path.dirname(f), m.group(1))).replace(os.sep, "/"))
files = sorted(seen) + [p for p in ("package.json", "package-lock.json") if p in tree]
print(f"The gate executes {len(files)} files at {ref}:")
print("  " + "\n  ".join(files))
print()
stat = git("diff", "--stat", f"gate..{ref}", "--", *files).strip()
print(stat if stat else f"No change since the tag gate ({git('rev-parse', '--short', 'gate').strip()}). Nothing to review.")
if stat:
    print("\n" + git("diff", f"gate..{ref}", "--", *files))
