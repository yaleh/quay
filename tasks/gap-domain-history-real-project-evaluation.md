---
id: gap-domain-history-real-project-evaluation
title: Real-project domain-history model evaluation through standalone public
  Quay commands
status: ready
labels:
  - gap
  - domain-history
  - evaluation
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-evaluation-checker.test.mjs && node
    scripts/analysis/domain-history-real-evaluation.mjs --check
depends_on:
  - gap-domain-history-public-query-evidence
goal_ac: AC-1108
---
## Proposal

Execute the separately user-approved real-model evaluation stage for GOAL-932 / AC-1108, only after the public implementation is available. This is not implementation/unit-test evidence, Cloudpit acceptance or release. Use public Quay commands independently of Cloudpit code/services/profiles/UI. Only declared wesep-js, plantuml-js and quay source roots may be selected; read and freeze their stores without modifying task/goal content or status. Runtime report artifacts may be written only to the authorized project runtime location. Preserve prior successful latest artifacts for all other kinds.

<!-- dedup-ref --> Granularity decision: a separate real-model evidence boundary, not an extension of replay tests, with exact same-store dependency on gap-domain-history-public-query-evidence. Completed PEC-013 consumer/browser evidence is not this headless Quay-native evaluation; old PEC/GOAL-923/929/931 records and active GOAL-920 obligations remain unchanged. Coordinator instrument found no unrelated open peer. No Cloudpit UI/service/acceptance prerequisite is introduced.

## Plan

1. Preflight capabilities and configured Quay role/model/transport availability through existing infrastructure. Declare actual source workspace paths, selected roots/closure/exclusions, source authorities, exact hashes and implementation revision before dispatch. The wesep request originally described a 32-task corpus; enumerate its CURRENT selected root IDs and corpus hash, disclose changes/exclusions rather than forcing that count. 12/22 windows are display only, never hidden corpus truncation.
2. Record zero-model scope/cost/context estimate and execution protection using existing configured role/planner budgets. Run a real small project and a representative larger Quay corpus evaluation/plan, with wesep as the principal requested-corpus proof. Do not launch an unbounded whole expensive Quay store by default, invent blanket resource limits, bypass configured protection or start duplicate model infrastructure. If the declared scope is unavailable/unaffordable under existing configuration, stop and report what is missing.
3. Run actual public plan/run/status/show/query/evidence/validate commands with kind domain-history. Capture source-produced run IDs, phases, source/frozen plan/report hashes, producer/model/config provenance, actual versus unavailable usage, errors and full raw model replies. Prove source stores unchanged using frozen selected source content/status readings rather than trusting a run marker. Do not replace or delete historical successful latest kinds to make tests pass.
4. Replay every recorded raw reply through shipping codecs/analyzer without another paid call. Independently review supported, adverse and unresolved semantic samples against frozen raw evidence: multilabel themes/members, cross-unit relations with original kind/direction, developments/openItems, model versus mechanical authority and goal/commit/attempt coverage. Literal hash consistency is integrity, not semantic truth. Retain misleading/missing-ref controls that the shipping validator must reject; document genuine limitations without declaring missing evidence a pass.
5. Write docs/evidence/domain-history-real-evaluation.json and .md with relocatable evidence references, precise scope and sample decisions, actual public-command outputs, implementation-before-run attribution and references to full raw runtime artifacts. No fabricated quality threshold or unmeasured numerical target. If required semantic/evidence correctness fails, leave acceptance unfinished; if resources are missing park unfinished with explicit resume prerequisites, never pass-external/done.
6. Own scripts/analysis/domain-history-real-evaluation.mjs --check. It must read authentic source-produced runtime runs AFTER this implementation, not produce a fixture/model response seam or initiate new calls. Recompute provenance/hash/citation/coverage/public-command and reviewed-sample consistency. Missing/malformed evidence, replay-only/test-origin runs, preimplementation runs or unavailable required sources are named fail/not-evaluated nonzero. Add node:test checker controls with synthetic private evidence only; tests never invoke live models.

## Acceptance Criteria

- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 on source-produced postimplementation real-model runs, with a real small project, principal wesep requested-corpus proof and larger Quay representative evaluation/plan. Evidence declares exact current selected roots/IDs/hash/exclusions, scope changes from the original 32-task request, display-only windows, preflight estimate/configured protection and genuine model invocation provenance.
- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 after checking public plan/run/status/show/query/evidence/validate outputs, complete raw reply replay, preserved other-kind latest and unchanged source task/goal stores. A replay-only or preimplementation receipt cannot satisfy the real-run arm.
- [ ] `node scripts/analysis/domain-history-real-evaluation.mjs --check` exits 0 only with independently reviewed supported/adverse/unresolved semantic samples and frozen evidence links, not hashes alone. Missing/misleading references are rejected by shipping validation, model judgments remain distinct from mechanical facts, all required fact families have honest coverage and required correctness defects remain nonpass.
- [ ] `bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs` exits 0 with nonzero tests; checker rejects absent/malformed/swapped evidence, fake model-origin/preimplementation/replay-only runs, altered scope and semantic/citation mismatches, while a complete well-formed private positive control passes. This test result alone is not live evaluation evidence.

## Definition of Done

- [ ] Evidence binds actual source-produced postimplementation run records, frozen raw inputs/replies, selected IDs/hash, independent sample review decisions, current limitations and exact command/exit readings. Retained raw evidence survives worker cleanup in the authorized runtime, with durable digests/references.
- [ ] Required real-project/public-command/semantic arms genuinely pass; missing roles/model access/data/compute or uncorrected required defects keep this task unfinished and explicitly parked/reported, not terminal by waiver. No Cloudpit prerequisite, task-store mutation, unrelated service restart or default unbounded expensive run occurs.
- [ ] Checker tests run only via scripts/test.sh, use node:test/declared group and private fixtures, and never call live models/builds. Final --check is a read-only authentic-evidence checker, not a fixture switch or evidence generator. Source-complete, evaluated and released remain distinct claims.

## Touches

- scripts/analysis/domain-history-real-evaluation.mjs (new)
- docs/evidence/domain-history-real-evaluation.json (new)
- docs/evidence/domain-history-real-evaluation.md (new)
- plugin/test/domain-history-evaluation-checker.test.mjs (new)
- tasks/gap-domain-history-real-project-evaluation.md

## Filing boundary

Initially todo, parent null, strict same-store dependency. Filing does not execute a model. The user approved this later evaluation stage; the assigned executor must still honor existing configured execution protections and preserve all unavailable evidence as unfinished.