// @test-group product
// Fast boundary only: the real build/publish acceptance lives in plugin/test/shipped-set.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/shipped-set.test.mjs", integrationFile: "plugin/test/shipped-set.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
