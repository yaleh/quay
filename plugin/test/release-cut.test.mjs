// @test-group engine
// Fast boundary only: the real build/publish acceptance lives in plugin/test/release-cut.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/release-cut.test.mjs", integrationFile: "plugin/test/release-cut.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
