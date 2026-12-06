---
id: gap-default-suite-excludes-real-builds
title: Exclude real build/publish/restart acceptance from the default suite
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: test ! -e .github/workflows/build-integration.yml && ! grep -q
    'build-integration' .github/workflows/ci.yml && ! grep -q
    'dist-verify-node-floor' .github/workflows/ci.yml && grep -q
    'require_prebuilt_dist' scripts/test.sh && ! grep -q 'build_dist_once'
    scripts/test.sh && test "$(git ls-files '*.integration.mjs' | wc -l)" -eq 1
    && test -f packages/quay/dist/quay.js && test -f
    packages/quay-native/dist/quay-native.js && test -f
    plugin/vendor/quay/dist/quay.js && test -f
    plugin/vendor/quay-native/dist/quay-native.js && grep -q
    'publish-dist-branch.sh' .github/workflows/driver-restart-integration.yml &&
    grep -q 'QUAY_E2E_KERNEL_DIR'
    .github/workflows/driver-restart-integration.yml
---
## Proposal
Fan-in/CI 中不得包含任何 build 验证。build 只作为真实 build 运行并产出产物；测试只消费这些产物。此前的做法（把 13 个真实 build 测试移进 manual integration gates，再由 `build-integration.yml` 让 CI 跑真实 build）保留了一条 CI 内的 build 验证路径，并把 build 嵌进了 test 入口。现改为：CI 先跑真实 build，`scripts/test.sh` 只消费 `dist`，缺产物时以具名前置条件失败；driver-restart gate 同样先真实 build 再消费其 layout。

## Plan
- 删除 CI 中的 build 验证面：移除 `.github/workflows/build-integration.yml`，删除其 13 个 `*.integration.mjs` 与对应的 default-suite boundary stub，并从 `ci.yml` 去掉 `dist-verify-node-floor` job。
- 把 build 从 test 入口剥离：`scripts/test.sh` 删除 `build_dist_once`，改为 `require_prebuilt_dist()` 并在六个原调用点统一调用；缺少 `packages/quay/dist/quay.js`、`packages/quay-native/dist/quay-native.js`、`plugin/vendor/quay/dist/quay.js`、`plugin/vendor/quay-native/dist/quay-native.js` 之一时以 `PREBUILT_DIST_MISSING`（exit 3）失败。
- 让真实 build 成为 CI 的独立步骤：`ci.yml` 的 test job 先运行 `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist`，再运行 `bash scripts/test.sh`。
- driver-restart gate 先运行真实 build（`plugin/scripts/publish-dist-branch.sh`），测试只经 `QUAY_E2E_KERNEL_DIR` 消费该 layout，测试内部不再 build shipped layout。
- 在 prebuilt dist 上跑全量 suite，记录 `__OVERHEAD__ lock_hold_ms`，随后合并进 `develop`。

## AC
- [x] CI/fan-in 中无 build 验证：`.github/workflows/build-integration.yml` 已删除；13 个 `*.integration.mjs` 及其 default-suite boundary stub 已删除；`ci.yml` 无 `dist-verify-node-floor` job。
- [x] 测试只消费产物：`scripts/test.sh` 不调用任何 build；缺少 `packages/quay/dist/quay.js`、`packages/quay-native/dist/quay-native.js`、`plugin/vendor/quay/dist/quay.js` 或 `plugin/vendor/quay-native/dist/quay-native.js` 时以 `PREBUILT_DIST_MISSING`（exit 3）失败。
- [x] 真实 build 是 CI 的独立步骤：`ci.yml` 的 test job 先运行 `node packages/quay/scripts/build-dist.mjs` + `node packages/quay-native/scripts/build-dist.mjs` + `bash plugin/scripts/sync-vendor.sh --sync-dist`，再运行 `bash scripts/test.sh`。
- [x] driver-restart gate 先运行真实 build（`plugin/scripts/publish-dist-branch.sh`），测试只通过 `QUAY_E2E_KERNEL_DIR` 消费该 layout；缺产物时以具名前置条件 `PRECONDITION: QUAY_E2E_KERNEL_DIR is required` 失败，测试内部不再 build shipped layout。
- [x] 全量 suite 在 prebuilt dist 上完成且 `__OVERHEAD__ lock_hold_ms` ≤ 600000（`suite_exit=0`，`lock_hold_ms=231004`，231.0 s < 600000）。
- [x] 上述改动已合并进 `develop`（提交 `8b1cb76f4`，fast-forward；`develop` / `author` / worktree 均在该提交）。

## Evidence
- Final commit `8b1cb76f4` (`refactor(test): remove build verification from automated test paths`) after rebase onto `develop`: retires `build-integration.yml`, deletes its 13 `.integration.mjs` files and their boundary stubs, removes `dist-verify-node-floor` from `ci.yml`, removes `build_dist_once` from `scripts/test.sh`, and rewrites the driver-restart gate to consume a real build.
- `scripts/test.sh` now has `require_prebuilt_dist()`; all six former `build_dist_once` call sites call it; no `node packages/quay/scripts/build-dist.mjs` remains in the script (the real build runs before tests).
- Local real build succeeded: `node packages/quay/scripts/build-dist.mjs` (176 ms service runtime), `node packages/quay-native/scripts/build-dist.mjs` (139 ms), `bash plugin/scripts/sync-vendor.sh --sync-dist` mirror.
- Targeted tests: `driver-restart-integration-boundary`, `suite-speed-nested-skip`, `known-load-sensitive`, `package-json-bin` → 38/38 pass.
- `test-group-downgrade-check`: 1078 glob files, PASS.
- Full suite on the merged tree, run from the prebuilt dist: `suite_exit=0`; `__OVERHEAD__ lock_hold_ms=231004` (231.0 s < 600000); `build_dist_ms=2` (the test entry did not build); `run_static_checks_ms=27914`; zero real `passed=false` per-file lines; temp roots 275 created / 275 reaped / 0 leaked.
- Merge: fast-forward; `develop`, `author` and the worktree are all at `8b1cb76f4`.
- Master: `50d8c96b6` retired `.github/workflows/build-integration.yml` on the default branch (no history rewrite); `origin/master` no longer has that workflow.

## Touches
- `.github/workflows/ci.yml`
- `.github/workflows/driver-restart-integration.yml`
- `scripts/test.sh`
- `test/integration/driver-restart-busy-e2e.integration.mjs`
- `test/integration/README.md`
- `plugin/test/driver-restart-integration-boundary.test.mjs`
- `plugin/test/suite-speed-nested-skip.test.mjs`
- `plugin/test/select-tests-for-touches.test.mjs`
- `plugin/test/known-load-sensitive.test.mjs`
- `packages/quay/test/package-json-bin.test.mjs`
- `packages/quay/test/dashboard-kernel.test.mjs`
- `packages/quay/test/delivery-standalone-smoke-gate.test.mjs`
- `plugin/scripts/sync-vendor.sh`
- `plugin/scripts/runner-static-gate.ts`
- `plugin/scripts/checked-in-write-check.ts`
- `plugin/scripts/overhead-instrument.sh`
- `packages/quay/test/branch-model.test.mjs`
- `CLAUDE.md`
- `tasks/gap-default-suite-excludes-real-builds.md`

## DoD
No build verification remains in fan-in/CI; the test entry consumes prebuilt artifacts and fails with a named precondition when they are absent; the driver-restart gate runs a real build then consumes it; the full suite is green with lock_hold_ms ≤ 600000; and the change is merged into develop. Until the suite and merge boxes are checked, this task is not done.

## Dark Axis
该轴仍暗,理由: this change deletes test/workflow files (the retired build-integration gate, its 13 integration files and boundary stubs, and the ci.yml dist-verify job) and rewrites scripts/test.sh + ci.yml; it adds/removes no module and changes no dependency direction, so L_D/L_G has no new structure to measure.