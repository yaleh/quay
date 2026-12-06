// @test-group product
// Fast boundary only: the real build/publish acceptance lives in plugin/test/publish-dist-branch-closure-gate.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/publish-dist-branch-closure-gate.test.mjs", integrationFile: "plugin/test/publish-dist-branch-closure-gate.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
