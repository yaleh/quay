// @test-group engine
// Fast wiring guard for expensive Core/plugin build and publish integration gates.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

for (const integrationFile of [
  "packages/quay/test/build-dist.integration.mjs",
  "packages/quay/test/build-dist-smoke.integration.mjs",
  "packages/quay/test/build-plugin-dist.integration.mjs",
  "packages/quay/test/entry-guard-symlink.integration.mjs",
  "packages/quay/test/npm-pack-e2e.integration.mjs",
  "packages/quay/test/dashboard-kernel.integration.mjs",
  "packages/quay/test/delivery-standalone-smoke-gate.integration.mjs",
  "plugin/test/codex-plugin-surface.integration.mjs",
  "plugin/test/installed-layout-sibling-resolvability.integration.mjs",
  "plugin/test/publish-dist-branch-closure-gate.integration.mjs",
  "plugin/test/release-cut.integration.mjs",
  "plugin/test/shipped-set.integration.mjs",
  "plugin/test/shipped-shell-reachability.integration.mjs",
]) registerIntegrationBoundary({
  suiteFile: "plugin/test/build-artifact-integration-boundaries.test.mjs",
  integrationFile,
  workflowFile: ".github/workflows/build-integration.yml",
});

test("targeted shipped bundle builds are opt-in and wired to the isolated integration gate", () => {
  const workflow = fs.readFileSync(path.join(REPO_ROOT, ".github/workflows/build-integration.yml"), "utf8");
  for (const [file, marker, caseName] of [
    ["plugin/test/worker-driver.test.mjs", "registerShippedBundleIntegration", "shipped 自包含"],
    ["plugin/test/driver-anchor-takeover.test.mjs", "registerCrossBundleStopIntegration", "跨 bundle per-kind 停机"],
  ]) {
    const source = fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
    assert.match(source, new RegExp(`const ${marker} = process\\.env\\.QUAY_RUN_BUILD_INTEGRATIONS === \\"1\\" \\? test : test\\.skip`));
    assert.ok(workflow.includes(file), `${file} must run only through the manual integration workflow`);
    assert.ok(workflow.includes(caseName), `${caseName} must be selected by the isolated workflow`);
  }
});
