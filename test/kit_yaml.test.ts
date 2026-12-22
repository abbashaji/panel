// kit_yaml.test.ts (C-353): every workflow file the kit installs is valid YAML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDocument } from "yaml";

import { kitFiles } from "../src/kit.ts";

test("every workflow file the kit installs parses as YAML", () => {
  const workflows = Object.entries(kitFiles()).filter(([path]) => /^\.github\/workflows\/.+\.ya?ml$/.test(path));
  assert.ok(workflows.length > 0, "the kit installs workflow files");
  for (const [path, text] of workflows) {
    const errors = parseDocument(text).errors.map((e) => e.message);
    assert.deepEqual(errors, [], `${path} is not valid YAML`);
  }
});
