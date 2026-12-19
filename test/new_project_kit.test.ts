import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KIT_VERSION, kitFiles } from '../src/kit.ts';

const files = kitFiles();
const gate = files['.github/workflows/cell-gate.yml'];
const checks = files['.github/workflows/cell-checks.yml'];

test('gate starts for cell/, plan/ and genesis/ branches', () => {
  assert.ok(gate.includes("startsWith(github.head_ref, 'cell/')"));
  assert.ok(gate.includes("startsWith(github.head_ref, 'plan/')"));
  assert.ok(gate.includes("startsWith(github.head_ref, 'genesis/')"));
});

test('merge passes the PR title with --subject from an env variable', () => {
  assert.match(checks, /gh pr merge [^\n]*--squash --subject "\$PR_TITLE"/);
  assert.match(checks, /^\s+PR_TITLE: \$\{\{ inputs\.title \}\}$/m);
});

test('the title is never interpolated into a run line', () => {
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith('.github/workflows/')) continue;
    for (const line of text.split('\n')) {
      if (!/inputs\.title|pull_request\.title/.test(line)) continue;
      assert.match(line, /^\s*[A-Za-z_]+: \$\{\{/, `${path}: ${line}`);
      assert.doesNotMatch(line, /\brun:/, `${path}: ${line}`);
    }
  }
});

test('title input documents the three title forms', () => {
  assert.ok(checks.includes('cell(C-NNN):'));
  assert.ok(checks.includes('plan(W-NNN):'));
  assert.ok(checks.includes('genesis(I-NNN):'));
});

test('KIT_VERSION changed', () => {
  assert.notEqual(KIT_VERSION, 'c4a81d5e');
  assert.match(KIT_VERSION, /^[0-9a-f]{8}$/);
});

test('kitFiles still returns the same eight paths', () => {
  assert.deepEqual(Object.keys(files).sort(), [
    '.github/workflows/cell-checks.yml',
    '.github/workflows/cell-gate.yml',
    '.github/workflows/cell-preflight.yml',
    '.github/workflows/validate-plan.yml',
    'BLUEPRINT.md',
    'blueprint.yaml',
    'cells/_TEMPLATE.yaml',
    'docs/decisions.md',
  ]);
});
