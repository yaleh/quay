// @test-group product
// Fast boundary only: the real build/publish acceptance lives in packages/quay/test/npm-pack-e2e.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "../../../plugin/test/helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "packages/quay/test/npm-pack-e2e.test.mjs", integrationFile: "packages/quay/test/npm-pack-e2e.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
