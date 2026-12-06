// @test-group engine
// Fast boundary only: the real build/publish acceptance lives in plugin/test/codex-plugin-surface.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/codex-plugin-surface.test.mjs", integrationFile: "plugin/test/codex-plugin-surface.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
