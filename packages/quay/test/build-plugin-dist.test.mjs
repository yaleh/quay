// @test-group serial
// Fast boundary only: the real build/publish acceptance lives in packages/quay/test/build-plugin-dist.integration.mjs.
import { test } from "node:test";
import { registerIntegrationBoundary } from "../../../plugin/test/helpers/integration-boundary.mjs";

registerIntegrationBoundary({ suiteFile: "packages/quay/test/build-plugin-dist.test.mjs", integrationFile: "packages/quay/test/build-plugin-dist.integration.mjs", workflowFile: ".github/workflows/build-integration.yml" });
