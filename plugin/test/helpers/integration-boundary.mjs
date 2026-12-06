// Fast suite stubs for expensive real build/publish tests moved to manual integration gates.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalTestFiles } from "../../scripts/canonical-test-files.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export function registerIntegrationBoundary({ suiteFile, integrationFile, workflowFile }) {
  test(`${suiteFile} is a fast boundary stub for its manual integration gate`, () => {
    const selected = canonicalTestFiles(REPO_ROOT);
    assert.ok(selected.includes(suiteFile), `the boundary stub remains selected by the default suite: ${suiteFile}`);
    assert.ok(!selected.includes(integrationFile), `the real build test stays outside the default suite: ${integrationFile}`);
    assert.ok(fs.statSync(path.join(REPO_ROOT, integrationFile)).isFile(), `real integration test remains present: ${integrationFile}`);
    const workflow = fs.readFileSync(path.join(REPO_ROOT, workflowFile), "utf8");
    assert.ok(workflow.includes(integrationFile), `${workflowFile} must directly invoke ${integrationFile}`);
  });
}
