// @test-group product
// Fast boundary only: the real build/publish acceptance lives in packages/quay/test/build-dist-smoke.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "../../../plugin/test/helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "packages/quay/test/build-dist-smoke.test.mjs", integrationFile: "packages/quay/test/build-dist-smoke.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
