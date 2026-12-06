// @test-group product
// Fast gate-registration/fail-closed checks; real pack/install acceptance is manual.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveGate, listGates } from "../src/gate/registry.ts";
import { registerIntegrationBoundary } from "../../../plugin/test/helpers/integration-boundary.mjs";

test("delivery-standalone-smoke is listed as a fixed gate", () => {
  assert.ok(listGates().includes("delivery-standalone-smoke"));
});

test("a fixed gate pointed at a missing script fails closed without running packaging", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-m52-fixed-bad-"));
  try {
    fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".quay", "gates.yml"), ["fixed:", "  - name: bogus-smoke", '    script: "/no/such/script.sh"', ""].join("\n"));
    const r = await resolveGate("bogus-smoke", dir)({ id: "T" });
    assert.equal(r.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

registerIntegrationBoundary({ suiteFile: "packages/quay/test/delivery-standalone-smoke-gate.test.mjs", integrationFile: "packages/quay/test/delivery-standalone-smoke-gate.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
