// @test-group product
// Fast boundary only: the real build/publish acceptance lives in plugin/test/shipped-shell-reachability.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "./helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "plugin/test/shipped-shell-reachability.test.mjs", integrationFile: "plugin/test/shipped-shell-reachability.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
