// @test-group product
// Fast boundary only: the real build/publish acceptance lives in plugin/test/installed-layout-sibling-resolvability.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/installed-layout-sibling-resolvability.test.mjs", integrationFile: "plugin/test/installed-layout-sibling-resolvability.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
