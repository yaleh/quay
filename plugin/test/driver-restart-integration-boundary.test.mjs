// @test-group engine
// Keeps the real process/restart acceptance gate out of scripts/test.sh's default suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalTestFiles } from "../scripts/canonical-test-files.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const INTEGRATION_TEST = "test/integration/driver-restart-busy-e2e.integration.mjs";
const INTEGRATION_WORKFLOW = ".github/workflows/driver-restart-integration.yml";

test("driver restart real-process acceptance stays outside the default suite and on a manual isolated gate", () => {
  const files = canonicalTestFiles(REPO_ROOT);
  assert.ok(files.includes("plugin/test/driver-restart-integration-boundary.test.mjs"),
    "the boundary guard itself must be selected by the default suite");
  assert.ok(!files.includes(INTEGRATION_TEST),
    "the shipped-kernel real-process E2E must not be pulled into scripts/test.sh's default glob");

  const integrationPath = path.join(REPO_ROOT, INTEGRATION_TEST);
  assert.ok(fs.statSync(integrationPath).isFile(), "the real acceptance test must remain present, not deleted");
  const workflow = fs.readFileSync(path.join(REPO_ROOT, INTEGRATION_WORKFLOW), "utf8");
  assert.match(workflow, /^on:\s*\n\s+workflow_dispatch:\s*$/m,
    "real restart acceptance must be manually dispatched, not run on every push/PR");
  assert.match(workflow, /node --experimental-strip-types --test --test-concurrency=1 test\/integration\/driver-restart-busy-e2e\.integration\.mjs/,
    "the isolated gate must execute the real acceptance file directly and serially");
  assert.match(workflow, /publish-dist-branch\.sh/,
    "the gate must run a real build before the acceptance test (build is not a test step)");
  assert.match(workflow, /QUAY_E2E_KERNEL_DIR=/,
    "the acceptance test must consume the real build's layout, not build its own");
  assert.match(fs.readFileSync(integrationPath, "utf8"), /PRECONDITION: QUAY_E2E_KERNEL_DIR is required/,
    "the acceptance test must fail with a named precondition when no prebuilt layout is supplied");
  assert.doesNotMatch(workflow, /scripts\/test\.sh|full-suite-runner\.ts/,
    "the integration workflow must not recursively launch the default/full suite");
});
