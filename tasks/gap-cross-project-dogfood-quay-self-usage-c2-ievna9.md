---
id: gap-cross-project-dogfood-quay-self-usage-c2-ievna9
title: "[cross-project dogfood] coldstart-warmup-carrier labels workspace rows
  operator-supplied purely from options.workspaces.length >= 2, never…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-899764-1797985132659-ievna9` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: coldstart-warmup-carrier labels workspace rows operator-supplied purely from options.workspaces.length >= 2, never verifying the root, so two empty directories satisfy the real-root reading.

**Quay-side components**: `plugin/scripts/coldstart-warmup-carrier.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/coldstart-warmup-carrier.ts:1583` — kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"
- `tasks/gap-ac1020-coldstart-real-project-roots.md:40` — `kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"` —— 只要收到 2 个 --workspace 就自称 operator-supplied，从不看 root 是什么
- `tasks/gap-ac1020-coldstart-real-project-roots.md:44` — 一个只有 ... 两个空 tasks/ 的根 ... 把两行写成 kind:"operator-supplied"，AC-1020 的 criterion ... exit 0

- round: `cpd-899764-1797985132659-ievna9` (record `cross-project-dogfood@cpd-899764-1797985132659-ievna9::c2`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Fix（2026-12-23，worker `gap-cross-project-dogfood-quay-self-usage-c2-ievna9`）

**The claim holds on Quay's own tree, and the defect is fixed.** The cited line was not the only
instance: the SAME count-derived expression also produced `benchmark.production.sectionsPerWorkspace`
(`… ? null : productionSections`), so both label and benchmark shape were read off the argument
count. Both now come from a measurement of the root.

### AC1 — reproduced from the cited positions (pre-fix bytes, then post-fix)
Harness: `runColdstartCarrier({ workspaces:[a,b], productionCallFn: controlledDrainCallFn, runScale:false, runIsolation:false, reportCall:<replay> })` in this worktree, with `a`/`b` holding only a copied `.quay/config.yml` and an EMPTY `tasks/`.
- pre-fix ⇒ `taskCounts:[0,0]`, rows `{"name":"supplied-1","root":"/tmp/c2-repro-3my8MZ/empty-a","kind":"operator-supplied"}`, `{"name":"supplied-2","root":"/tmp/c2-repro-3my8MZ/empty-b","kind":"operator-supplied"}` — the root was never read; only the argument count decided the label.
- post-fix, same input ⇒ rows `prod-a`/`prod-b` `kind:"generated-fixture"` (`frozen:24 covered:24`), and `warmup.reasons` names each refused root: `supplied workspace root /tmp/c2-repro-M1R3wf/empty-a: the resolved tasks dir holds no task files (/tmp/c2-repro-M1R3wf/empty-a/tasks) — nothing to warm` (+ the same line for `empty-b`).

### AC2 — the fix verified on Quay's own tree
`verifyRealWorkspaceRoot(root, { scratchDir, readTasks })` now decides `kind`, with five clauses (each a direct reading, first failure returned by name): ① the root carries its OWN readable `.quay/config.yml` and `loadConfig(root)` resolves exactly that file; ② the enabled provider's `tasks_dir` resolves INSIDE the root; ③ that dir holds ≥1 task file; ④ `realpath(root)` is not inside this carrier's own `.quay/coldstart` scratch; ⑤ the Provider ABI really reads ≥1 task from it. `kind` is given ONLY by `ok`. In the production arm EVERY supplied root is verified first; any refusal refuses the WHOLE declared group (no silent drop, no 1-real-1-fake mixed run), falls back to the fixture twins and names every bad root in `warmup.reasons`. `warmup.workspaces[]` rows now carry the measured `evidence` (five fields), and `benchmark.production.sectionsPerWorkspace` is null only when a verified group really ran.

- `node --no-warnings --experimental-strip-types --test plugin/test/coldstart-warmup-carrier.test.mjs` ⇒ **exit 0, tests 18 / pass 18 / fail 0**（A B C D E F G H I J K L M + new N N2 N3 N4 O）。
- New arms alone (`--test-name-pattern '^(N|N2|N3|N4|O) '`) ⇒ **exit 0, tests 5 / pass 5 / fail 0**.
- Mutation control: forcing `refuse()` to return `ok:true` (constant-true judge) ⇒ same command **exit 1, tests 5 / pass 0 / fail 5**; first assertion `an empty tasks/ directory must NOT verify`; arm O's failing row printed `"kind":"operator-supplied" … "taskCount":0`（正是缺陷形状）。Restored byte-for-byte and rerun ⇒ **5/5 green**.
- scoped gate (the SAME one fan-in runs): `bash scripts/test.sh --for-task gap-cross-project-dogfood-quay-self-usage-c2-ievna9 --allow-thin` ⇒ **exit 0, RESULT: COMPATIBLE**, tests 18 / pass 18 / fail 0（31.6s）。The first `--verify-run` pass was `exitCode:3 / not-evaluated / no-failing-lines-in-suite-log` because this fresh worktree had no `packages/*/dist`（`PREBUILT_DIST_MISSING`）; after building dist in the worktree the gate is green (no code change in between). No untracked tree change from the build (`git status` only the runtime verify-state file, since removed).
- anti-drift: `ANTI-DRIFT OK: task gap-cross-project-dogfood-quay-self-usage-c2-ievna9 — 2 actual file(s), all within declared Touches (3 glob(s))`.
- registry-bare-filename-scan ⇒ **exit 0**, `PASS … none in dead set (after=15)`.

### ADR-007 dark axis
- 该轴仍暗,理由: 本修复只改 `plugin/scripts/coldstart-warmup-carrier.ts` 及其测试文件——新判定留在该模块内（未新增模块、未新增跨层 import 边、未新增载体路径；唯一的 Provider 读取复用了该文件既有的动态 import），L_D/L_G 无可测增量；且本机无 `archguard` CLI（`command not found`），不把「没跑成」记成 0 环读数。

## Touches
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/test/coldstart-warmup-carrier.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-ievna9.md`
