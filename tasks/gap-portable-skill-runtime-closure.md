---
id: gap-portable-skill-runtime-closure
title: Codex / agy 可移植技能包携带所引用的 runtime bundle 闭包
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

Codex 与 agy 发布的可移植 skill 正文会引用运行时工具，但当前 host package 边界没有证明这些工具所需的 `scripts/dist/*.js` bundle 实际随包交付。源码 `.ts` 经 publish-dist-branch 构建为 bundles、移除 raw TS，再由 build-plugin-dist 的 rewrite 将 skill 引用改写为 `${CLAUDE_PLUGIN_ROOT}/scripts/dist/*.js`；上游 artifact 有 bundles、stable dist 也完整，并不证明 Codex 与 agy 的后续组装和安装包仍有这些文件。修复应从发布后的已改写 skills 推导引用闭包，不维护手写 bundle 清单，并在每个 host package boundary 上验证完整性。

<!-- dedup-ref -->Related but distinct from `gap-codex-skills-pack-parity-and-install-loop`, `gap-agy-package-portable-skills-and-install`, `gap-host-skills-single-source`, and `gap-host-release-and-user-scope-install`: those completed tasks cover skill selection, package/install paths, source-of-truth, and host release state; this task covers referenced executable/runtime-file closure in the assembled host package and install boundary, which their recorded ACs do not establish.

## Plan

1. Inspect published/re-written portable skill bodies and derive the referenced `scripts/dist/*.js` set from their actual references. Include any non-code runtime files required by referenced tools when the dependency is demonstrated; do not add a parallel hand-maintained bundle list.
2. Update the Codex package assembly/verification path and agy package staging/installation boundary so each validates the package it actually assembles or installs, not only the source tree, stable dist, or earlier publish artifact.
3. Keep stable dist as a CLI/MCP installation only and remove it as an agy plugin-root candidate. Ensure the agy skill package resolves its own required scripts independently of stable dist.
4. Add positive and negative package-boundary controls for both hosts. The positive package contains a referenced bundle and passes; the negative package omits a referenced bundle and fails with the missing path named.
5. Preserve the distinct semantics and existing invocations of task-schema-check, ready-pool-check, and CLI task check. Do not substitute one for another unless an equivalence test verifies the same behavior.

## AC

- [ ] Running `node --test plugin/test/codex-plugin-package.test.mjs` exits 0 with assertions that the required bundle set is derived from the post-publish/re-written portable skills and every derived bundle is present in the assembled Codex package; no hand-maintained bundle-name list is used as the authority.
- [ ] Running `node --test plugin/test/agy-stage1-adapter.test.mjs` exits 0 with package-boundary positive and negative controls: a referenced bundle present in the assembled agy package passes, while removing one referenced bundle fails and names its relative missing path. Any required non-code runtime files discovered for a referenced tool are included in the same derived closure check.
- [ ] The agy package/install verification fails if a required skill runtime bundle is absent from the agy package even when stable dist contains it; the test also proves stable dist is not selected as an agy plugin root and the installed skill package resolves its own scripts. `node --test plugin/test/agy-stage1-adapter.test.mjs` exits 0 with both controls exercised.
- [ ] `node --experimental-strip-types plugin/scripts/host-parity-check.ts --json` exits 0 for the Codex and agy package-delivery checks, and its tests retain the existing distinct checker behavior: task-schema-check, ready-pool-check, and CLI task check are not replaced or treated as equivalent without an explicit equivalence assertion.

## DoD

A real published artifact is assembled through both the Codex and agy host package paths, and each resulting package passes the derived runtime-closure checker with all referenced runtime files present. Removing one referenced bundle from each package produces a named-path failure, while restoring it returns that package to pass. The agy installed package can resolve its own skill scripts without treating stable CLI/MCP dist as a plugin root; Codex and agy retain the existing portable skill set and their independent install behavior.

## Touches

- `tasks/gap-portable-skill-runtime-closure.md`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `plugin/scripts/codex-plugin-package.ts`
- `plugin/scripts/agy-plugin-install.sh`
- `plugin/scripts/host-parity-check.ts`
- `plugin/agy/plugin.json`
- `plugin/hosts.json`
- `plugin/test/codex-plugin-package.test.mjs`
- `plugin/test/agy-stage1-adapter.test.mjs`
- `plugin/test/host-parity-check.test.mjs`
- `plugin/test/helpers/codex-live-fixture.mjs`
