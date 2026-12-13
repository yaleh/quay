---
id: gap-quay-suite-provider-home-isolation
title: quay suite：provider-spawning 入口隔离 HOME/CODEX_HOME/CLAUDE_CONFIG_DIR（配套
  gap-temporary-projects-cleanup-center）
status: superseded
labels:
  - gap
parent: null
children: []
extra: {}
---
## Proposal

The claudecodeui cleanup-center task (`gap-temporary-projects-cleanup-center`, 2026-12-13) measured that live
watchers keep re-indexing temporary projects because suite runs that spawn provider CLIs write transcripts into the
operator's real `~/.codex` and `~/.claude`. That task builds the index-side defense (sync exclusion + manual hide);
this is its quay-side companion in the same batch: every quay entrypoint that can spawn an agent must run under an
isolated HOME, CODEX_HOME, CLAUDE_CONFIG_DIR and XDG_* tree, so a test turn can never seed a permanent project in the
real user profile.

## Plan

1. Inventory the quay entrypoints that spawn provider CLIs (integration runner, cold-start e2e scripts, any fleet
   harness) and identify where the child env is assembled.
2. Point HOME at a per-run temp root and derive CODEX_HOME, CLAUDE_CONFIG_DIR, XDG_CONFIG_HOME, XDG_DATA_HOME,
   XDG_CACHE_HOME and XDG_STATE_HOME from it, for every such spawn site.
3. Add a preflight criterion (with a negative control) that asserts the effective child env does not name the real
   user home, and run it in the suite.
4. Record a before/after count of transcript files under the real provider roots across one suite run.

## AC

- [ ] every provider-spawning quay entrypoint sets HOME/CODEX_HOME/CLAUDE_CONFIG_DIR/XDG_* under a per-run temp root
- [ ] a preflight criterion, with a negative control, fails when an entrypoint resolves those roots to the real home
- [ ] one full quay suite run writes zero new transcript files under the operator's real ~/.codex and ~/.claude

## DoD

The real object is one executed quay suite run on an isolated HOME: record the child env readings and a before/after
count of transcript files under the real provider roots (0 new). A plan or a helper function alone does not pass.

## Touches

- scripts/cold-start-e2e.sh
- scripts/cold-start-oneliner-e2e.sh
- test/integration


Superseded: the intended companion task is gap-suite-child-provider-home-isolation (ready), already referenced by gap-temporary-projects-cleanup-center's Evidence; this filing was a duplicate created before that Evidence was read.