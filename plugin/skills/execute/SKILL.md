---
name: execute
description: Use when driving a task at status `ready` toward `done` — implements the plan, self-audits against AC/DoD, and asserts the `ready -> done` gate via `quay task check`. Takes the epic branch (drive children to done, then integration-accept) when the task's derived role is `compound`. Invoke with a task id and, optionally, a provider id (default `native`).
---

# quay:execute

## Host mapping

This skill ships in all four host packages (`plugin/hosts.json` → `portableSkills`). The Method
below is host-neutral; only the harness spellings differ:

| Capability | Claude Code | Codex | agy | CodeBuddy |
|---|---|---|---|---|
| invoke | `/quay:execute <task-id>` (or `Skill(execute)`) | `$execute <task-id>`, or read `SKILL.md` and follow it | `/execute <task-id>`, or read `SKILL.md` and follow it | `/execute <task-id>`, or read `SKILL.md` and follow it |
| subagent | `Agent` (fresh context per phase / per self-audit) | `codex exec "<prompt>"` (a separate process), **or run the phases serially in this session** | no subagent dispatch — **run the phases serially in this session** | no subagent dispatch — **run the phases serially in this session** |
| cross-session | `ListAgents` → `SendMessage` | not available — no cross-session driving; do the work in this session | not available — do the work in this session | not available — do the work in this session |
| MCP | `mcp__plugin_quay_quay__<tool>` (plugin auto-registers) | the quay MCP tool `<tool>` (server registered as `quay`) | the quay MCP tool `<tool>` from the user-level server (`agy mcp add quay node ~/.local/share/quay/quay.js mcp`) | the quay MCP tool `<tool>` from the user-level server (`codebuddy mcp add-json -s user quay '<server-json>' (~/.codebuddy/.mcp.json)`) |
| plugin root | `${CLAUDE_PLUGIN_ROOT}/…` | the package root (sibling of `.codex-plugin/`) | the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js` | the installed package dir, or the stable dist `~/.local/share/quay/quay.js` |

**No-subagent hosts run the per-phase build and the self-audit serially in one session** — that
is the shipped degraded fallback (`implement-phase` / `self-audit-ac`), not a failure. **Fail-closed
conditions**: a same-session self-audit must be *labelled* as such — ⛔ never report it as the
independent fresh-context audit; where an AC/DoD requires independent verification (or the G3/G4
audit is the only thing standing between a claim and `done`), record the unmet independence and
route to `needs-human` instead of ticking the AC. A gate refusal is likewise never force-passed.

λ(taskId: TaskId, provider: ProviderId = "native") → ExecutionOutcome

Layer-2 orchestration Skill (quay-native-design.md §5) for the `ready` status.
Corresponds to the `execute` operation in the status model (design §3):
`ready → done ⟺ AC satisfied ∧ DoD passed (integration acceptance for epics)`.

Iteration history — the two intro honesty notes (iterations 1 and 18) and the
per-iteration Gaps narrative through iteration 61 — lives in
`references/iteration-history.md`. This body keeps only the currently-open gaps.

## Spec

```
ExecutionOutcome = Done | NeedsHuman(reason: String)

executeTask :: (TaskId, ProviderId) → ExecutionOutcome
executeTask(id, provider) = {
  task:    quay task view <id> --provider <provider> --json,
  assert:  task.status == "ready",
  role:    task.role,   -- DERIVED (design §2): children non-empty => compound
  return:  case role of
    "primitive" → executeLeaf(task, provider)
    "compound"  → executeEpic(task, provider)
}

-- Leaf path: implement the plan's Phases, TDD-style (borrowed discipline
-- from the seed's primitive-executor, scoped to quay-native's own tooling —
-- no epicd CLI calls).
executeLeaf :: (Task, ProviderId) → ExecutionOutcome
executeLeaf(task, provider) = {
  forEachPhase: implementPhaseRedGreen(task),   -- write/adjust tests, make them pass
  selfAudit:    reRunAC(task),                  -- check AC boxes only when actually verified true
  gate:         quay task check <id> --provider <provider>,
  return: case gate.ok of
    True  → { quay task edit <id> --status done --provider <provider> ; Done }
    False → NeedsHuman(gate.reason)
}

-- Compound (epic) path: design §4's execution process.
executeEpic :: (Task, ProviderId) → ExecutionOutcome
executeEpic(task, provider) = {
  ensureChildrenExist: task.children,           -- created at authoring or now, on a late split
  driveEach:  [ driveChildToDone(c, provider) | c <- task.children ],  -- recursive: todo->author->ready->execute->done
  integrationAccept: runEpicLevelACAndDoD(task),
  return: case integrationAccept of
    Pass → { quay task edit <id> --status done --provider <provider> ; Done }
    Fail → NeedsHuman("integration acceptance failed")
}
```

## Method — named steps, each with a stated environment-capability requirement and a degraded fallback (mirrors quay:author's QN-003 structure; leaf path only — epic path untested at v0)

1. **`implement-phase`** — `quay task view <id> --provider <provider>
   --json`; for each Plan phase, write/adjust tests first, confirm they
   fail for the expected reason, then implement the minimum change to pass
   (Red/Green, borrowed from the seed's `primitive-executor` discipline).
   - *Dispatch-capable target:* own fresh-context subagent per phase.
   - *Degraded fallback:* same-session sequential implementation (this
     environment's current mode — no subagent-dispatch primitive found, per
     `quay:author`'s QN-003 finding, which applies equally here).
   - **Negative/error-path sub-check (added iteration 61, generalizing a
     pattern discovered across iterations 58-60 — QN-062/063/064):** before
     treating a Plan phase's happy-path test as sufficient, explicitly ask
     whether the phase's target code has an **untested failure mode** at
     any of these three, now-repeatedly-demonstrated distinct points, and
     close it if genuinely open (do not manufacture one if the phase has
     none):
     1. **connection/startup failure** — does the call path correctly
        propagate a failure to *start* or *connect* to the thing being
        driven (a crashing subprocess, an unreachable Provider), rather
        than hanging or crashing the host process? (QN-062: a malformed
        `QUAY_GITHUB_REPO` causing `resolveRepo()` to throw, verified
        through both Core CLI's eager-connect and Core MCP's lazy-connect
        paths.)
     2. **malformed/absent input shape** — does the call path handle a
        real-but-degenerate data shape from an external source (`null`/
        `undefined` where a string is expected, an empty collection),
        distinct from every existing fixture, without crashing? (QN-063:
        `null`/`undefined` GitHub issue `body`, previously only exercised
        via an empty-string stand-in.)
     3. **live mid-session failure** — does the call path correctly
        surface a failure that occurs *after* a successful connection, in
        the middle of an otherwise-successful session (a live upstream
        call failing partway through), without crashing the host process
        or silently swallowing the failure? (QN-064: a live `gh api` 404
        from inside `fetchAllIssues()`, occurring after a successful
        Provider connect.)
     This sub-check is a **documented consequence of real, independently-
     justified work already performed** (iterations 58-60 each found and
     closed a genuinely distinct instance of this category by first
     grepping `experiments/quay-native-bootstrap/provenance.md`/the target source for prior
     coverage) — it is written here so a future `implement-phase` pass
     treats this as a standing consideration for *any* Plan phase touching
     an external boundary (a Provider subprocess, a network call, a
     parsed external data shape), not as three now-closed, one-off tasks.
     It does **not** mandate manufacturing a negative-path test where none
     is genuinely open (G5) — only that the question be asked and the
     answer (open/already-covered/not-applicable) be recorded, the same
     discipline `self-audit-ac` already requires for AC checkboxes.
2. **`self-audit-ac`** — check off `## AC` checkboxes **only when
   independently re-verified true** against the actual code/tests — never
   because "it should work."
   - *Dispatch-capable target:* an independent subagent re-runs
     tests/diff-review before checkboxes are trusted.
   - *Degraded fallback:* same-session re-run of the actual test suite
     (not trusting a prior "it passed" claim), matching iteration 0's
     QN-006 execution discipline.
   - **Independent-audit requirement (not optional):** this self-audit step
     is a **necessary but explicitly insufficient** substitute for G3's
     out-of-band audit. The `ready->done` gate transition produced by this
     Skill is **provisional** until a genuinely separate (fresh-context)
     adjudicate-style check co-signs it — see
     `experiments/quay-native-bootstrap/audits/iteration-N-adjudicate.md` for the mechanism this
     experiment currently uses to satisfy that requirement. Do not treat a
     green `self-audit-ac` + green `gate-check` as sufficient proof of
     correctness on its own (G3/G4).
3. **`gate-check`** — run `quay task check <id> --provider <provider>
   --json`. If `ok: true`, run `quay task edit <id> --status done
   --provider <provider>`. If `ok: false`, do not force it — report the
   gate's `reason` (e.g. "N/M AC checkboxes checked") and leave the task at
   `ready` for another pass, or route to `needs-human` if a genuine blocker
   (not an implementation-layer gap) is found.
   - **Status routing (before implementing):** if the task is **not** at `ready`
     (e.g. `needs-human`, `todo`), STOP — do not implement against it. When a
     human explicitly asks to re-send/resume a `needs-human` task, route to
     `$quay-recover-dispatch`; it owns the CAS status transition and hands the
     task back to the running driver. This Skill never flips a parked task.
   - **Gate-refusal routing:** a refused gate is TRIAGED first (genuine unmet AC
     vs. a stale/misjudged reading — e.g. a stale worktree copy, a `task_check`
     vs. fan-in parser disagreement, a `（待外部）` criterion). Never force
     `done` and never tick an AC to make the gate pass; a misjudgement is a
     mechanism defect to report, not a box to check.

## Gaps (current — full iteration history in `references/iteration-history.md`)

- **No subagent-dispatch primitive is assumed.** `self-audit-ac`'s degraded
  fallback (same-session sequential re-run) is the shipped default; true
  reviewer independence needs a host that can dispatch a fresh context, which
  this Skill neither requires nor verifies. (QN-003 / iteration 1; unchanged.)
- **A real epic `integrationAccept` failure is still unexercised.** The third
  `executeEpic` `needs-human` trigger — all children `done`, the epic's own
  integration acceptance fails — has only been triggered by an authored,
  deliberately-unsatisfiable AC (iteration 9, QN-022/QN-023), never by an
  implementation-level failure.
- **The independent adjudicate-style audit is not mechanized here.**
  `self-audit-ac` is necessary but not sufficient (G3/G4); a separate
  fresh-context audit is required and remains an external step.
- Every other iteration finding (provider parameterization, compound-gate
  recursion, manda timing envelope, iteration-61 negative-path discipline,
  and all per-iteration closures) is historical: see
  `references/iteration-history.md`.
