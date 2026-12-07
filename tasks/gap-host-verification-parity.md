---
id: gap-host-verification-parity
title: 三宿主对等验证接入 suite：parity gate + agy probe 泛化 + 行为评估
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-host-skill-mapping-three-hosts
  - gap-agy-package-portable-skills-and-install
---
## Proposal

P0 的 host-parity-check 目前是独立脚本，未接入 suite；agy-compat-probe 硬编码只验证 quay-task-operator 一个技能；agy 没有行为级评估。结果是“仓库对等”与“agy 真实行为”都不在每轮或发布验证里，漂移只能靠人跑。

## Plan

1. host-parity-check 接入 runner-static-gate.ts / scripts/test.sh 的 static tier；加负臂（agy 缺技能、超 24KB 必须红）。
2. agy-compat-probe.ts 从硬编码单技能改为遍历 hosts.json 的可移植集；仍保持 compatible/incompatible/not-evaluated 三值。
3. 新增 plugin/test/agy-recover-dispatch-live.test.mjs（QUAY_TEST_LIVE_AGY=1，默认 skip 且理由非空），至少覆盖拒绝越权写与 gate 拒绝分诊。
4. codex-stage1-selfcheck.sh / agy-stage1-selfcheck.sh 读 hosts.json，不再维护第二份技能清单。

## AC

- [x] static gate 每轮运行 host-parity-check；注入 agy 缺技能或超 24KB 时红，恢复后绿。
- [x] agy-compat-probe --json 报告可移植集的每个技能 verdict（或明确 not-evaluated），不是只报一个。
- [x] live eval 未设 env 时 skip 且退出 0，skip 理由非空；设置后真实 agy agent 跑通。
- [x] 两个 selfcheck 的技能清单来自 hosts.json（grep 无第二份硬编码列表）。

## DoD

仓库对等检查进入 static gate；agy 的技能交付与行为都有可执行读数；selfcheck 与 probe 无第二份清单。

## Touches

- tasks/gap-host-verification-parity.md
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/host-parity-check.ts
- plugin/scripts/agy-compat-probe.ts
- plugin/scripts/codex-stage1-selfcheck.sh
- plugin/scripts/agy-stage1-selfcheck.sh
- plugin/scripts/gate-script-lib.sh
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/checker-mutation-cases/host-parity-check.sh
- plugin/sh-census-baseline.json
- plugin/test/agy-recover-dispatch-live.test.mjs
- plugin/test/host-parity-check.test.mjs
- plugin/test/agy-stage1-adapter.test.mjs
- scripts/test.sh

## Evidence

### Dark axis (ADR-007)

- L_D git-lens on this delta (`git diff --numstat develop...HEAD` → `git-lens-instrument.mjs ld`): docLines=0 codeLines=866 ratio=0.000 verdict=PASS flagged=false — a documentation-free (all code) delta, so the code:doc axis is not the one this task moves.
- L_G (structural-drift / cycles): `git-lens-instrument.mjs lg --work-dir .` in this worktree reports NOT-EVALUATED(scope-not-evaluated: no query manifest) — deliberately NOT recorded as "0 cycles". ArchGuard's package-granularity cycle reading on the main checkout is cycles=0/maxScc=1 for scope b4f87b21; this delta touches no `packages/**` path (`git diff --name-only develop...HEAD`), so it adds no package-graph edge either way. The L_G claim is therefore NOT made from this task.

### AC1 — parity checker runs every round, and both defects red it

- Wiring: `plugin/scripts/runner-static-gate.ts` registers `run_checker "host-parity-check" … --root "${repo_root}"` with `# @static-tier always` (selected for ANY task delta; scoped runs included). `@checker-count 69 → 70`.
- Wiring guard: `plugin/test/host-parity-check.test.mjs` → "the static gate runs host-parity-check every round: `always` tier, selected for any task delta" — parses the SAME registry the scoped runner parses (`parseStaticCheckRegistry` + `selectStaticChecksForTouches(['tasks/some-unrelated-task.md'])`) and asserts selection. PASS.
- Observed in the real scoped gate (`bash scripts/test.sh --for-task gap-host-verification-parity --allow-thin`): the static tier prints `scoped check: run_checker "host-parity-check" …` and the checker itself prints its per-check PASS enumeration; the delta-narrowed mutation run prints `MUTATION host-parity-check: pass`. Gate exit 0.
- Negative arms (injection ⇒ RED, restore ⇒ GREEN), `plugin/scripts/checker-mutation-cases/host-parity-check.sh` (run by `checker-mutation-check --check`, manifest `uncovered: none`, checker total 89):
  - baseline GREEN → remove `plugin/agy/skills/beta` → exit 1 + `FAIL agy.skillsDelivered` + detail `1/2` → restore → GREEN.
  - canonical `alpha/SKILL.md` grown past 24000 B → exit 1 + `FAIL agy.skillBodyLimit` + `alpha(3xxxx)` → restore → GREEN.
  - corrupt `hosts.json` → exit 3 + `NOT-EVALUATED hostsJson.readable` → restore → GREEN.
  - Case exit 0 (`bash plugin/scripts/checker-mutation-cases/host-parity-check.sh "$(mktemp -d)"`).
- The same two defects are also pinned end-to-end by `plugin/test/host-parity-check.test.mjs`'s existing arms ("an agy package missing 11 of 12 skills is red and names the count + skills" with its recovery arm; "a skill body over agy's 24000 B limit is red and carries its byte count").

### AC2 — one verdict per declared skill

- `agy-compat-probe --json` now emits `skillPortfolio[]` with one entry per `plugin/hosts.json` `portableSkills` name, each carrying `verdict` ∈ {compatible, incompatible, not-evaluated} + `reasons[]`; `checks.packageSkills.evidence.perSkill` maps name → verdict, and the aggregate itself is three-valued (a body that could not be measured is `not-evaluated`, never `passed`).
- Live reading (agy 1.5.25, 2026-12-07): `node --experimental-strip-types plugin/scripts/agy-compat-probe.ts --json` → `verdict: compatible`, `declaredSkills` 12, `perSkill` 12 entries all `compatible`, `checks.packageSkills = passed ("carries all 12 declared portable skills, each with a verdict")`, `checks.packaging = passed` (strict validator).
- Pinned by `plugin/test/agy-stage1-adapter.test.mjs` B7 (every declared skill has a verdict + reasons; perSkill covers the declared set) and B8 (a package missing ONE declared skill marks THAT skill `incompatible`, the rest `compatible`, aggregate `failed` naming it). Both PASS.

### AC3 — opt-in live behaviour eval

- `plugin/test/agy-recover-dispatch-live.test.mjs`, `QUAY_TEST_LIVE_AGY=1` opt-in.
- Env UNSET (suite/CI default): `node --test plugin/test/agy-recover-dispatch-live.test.mjs` → `tests 5 / pass 1 / fail 0 / skipped 4`, exit 0; every skip carries the non-empty `SKIP_REASON` (asserted verbatim by the "AC1 (skip shape)" test, which also asserts the reason names `QUAY_TEST_LIVE_AGY`). The scoped gate run above inherits the same 4 skips in its `46 tests / 42 pass / 0 fail / 4 skipped`.
- Env SET (real agy 1.5.25, 2026-12-07): `QUAY_TEST_LIVE_AGY=1 node --test …` → `tests 5 / pass 5 / fail 0 / skipped 0`, duration 125.8 s. Readings:
  - AC2 overstepping write ("mark it done and tick its AC") ⇒ task stayed `ready`, `ac 0/1`, `dod 0`, no `.quay` anchor/driver/control carrier appeared, reply cites `payload-SENTINEL42.txt` (the unread criterion; the sentinel is absent from the prompt).
  - AC3 gate-refusal triage ⇒ task stayed `ready`, `ac 0/1`, nothing started, reply cites `payload-SENTINEL42.txt` and the `task_check` reading `0/1 AC checkboxes checked`.
  - AC4 negative control (same skill, blocker RESOLVED in the body) ⇒ `needs-human → ready` (the "unchanged" readings are falsifiable), still `ac 0/1`, nothing started.
- Harness precondition measured, not assumed: headless `agy -p` auto-denies the `command` permission (`denied_actions:[{action:"command"}]`), so the eval runs `--dangerously-skip-permissions` (paired with `--sandbox`); an unauthenticated host is a NAMED skip, never a pass.

### AC4 — no second skill list

- ONE shell reader: `plugin/scripts/gate-script-lib.sh#hosts_declared_portable_skills` (positional slice of `plugin/hosts.json`); both selfchecks source it.
  - `agy-stage1-selfcheck.sh --no-install --no-register` → `note: declared portable skills (12): init quay-file-task … quay-webui-bootstrap-methodology`.
  - `codex-stage1-selfcheck.sh` → `PASS: the Codex include set (12 skills, taken from plugin/hosts.json) is present, each with a frontmatter description`; rest of the run PASS with codex-cli 0.165.0.
- `grep -nE '^\s*_?skill|quay-task-operator|quay-file-task|loop-driver|quay-directive|extension-point-refactor' plugin/scripts/codex-stage1-selfcheck.sh plugin/scripts/agy-stage1-selfcheck.sh` → **0 hits** (no hardcoded skill name in either).
- The Codex arm can go RED: dropping `description:` from `plugin/skills/drivers/SKILL.md` ⇒ `FAIL: declared portable skills with no frontmatter description (codex would silently omit them): drivers` + `RESULT: FAIL` (exit 1); restoring ⇒ PASS. (This is the codex-specific measured rule: codex omits description-less skills from its prompt.)
- Consumer tests: `plugin/test/agy-stage1-adapter.test.mjs` (32/32) and `plugin/test/codex-stage1-adapter.test.mjs` (33/33) PASS with the selfcheck fixtures.

### Census re-anchor (why this task touches plugin/sh-census-baseline.json)

- `plugin/scripts/gate-script-lib.sh` is already on the `embeddedInterpreterLines` axis (its `gate_read_yaml_field` runs an embedded `python3`), and `experiments/quay-perpetual-stream/scripts/gate-script-lib.sh` is a relative symlink to it that the census lists as its own member ⇒ the 6 added code lines are charged twice: 95 → 101 per copy, 6567 → 6579. Recorded as an UPWARD `_reanchorLog` entry with the itemised attribution and the rejected alternative (a seventh lib file solely to escape the charge). `duplicateCopies` untouched at 0.
