---
id: AC-1132
title: A published round's reportRepair verdict must be one this tree's own
  reader reproduces from the same carrier, so a resident process running pre-fix
  code cannot publish a not-evaluated verdict
status: draft
kind: criterion
goal: GOAL-932
criterion: "node --no-warnings --experimental-strip-types --input-type=module -e
  'import fs from \"node:fs\"; import { readReportRepairProjection } from
  \"./plugin/scripts/driver-runtime.ts\"; const L =
  fs.readFileSync(\".quay/meta-driver-round.jsonl\",
  \"utf8\").trim().split(\"\\n\"); const last = JSON.parse(L[L.length - 1]);
  const f = (last.facts || []).find((x) => x && x.name === \"meta-driver\");
  const pub = f && f.value ? f.value.reportRepair : null; if (!pub) {
  console.error(\"NOT-EVALUATED: the published round carries no reportRepair\");
  process.exit(3); } const fresh = readReportRepairProjection(process.cwd());
  const norm = (x) => (x && x.evaluated === true ? \"evaluated:\" +
  String(x.state) : \"not-evaluated:\" + String(x.cause)); if (norm(pub) !==
  norm(fresh)) { console.error(\"UNMET: the published round says \" + norm(pub)
  + \" while this tree re-derives \" + norm(fresh) + \" from the same carrier,
  so the published verdict came from code older than the tree\");
  process.exit(1); } console.log(JSON.stringify({ state: fresh.state,
  nextAction: fresh.nextAction }));'"
expect: A passing run means every published round's reportRepair verdict is
  reproducible by the tree's current reader from the on-disk carrier; a resident
  process whose loaded code predates the carrier's vocabulary can no longer
  publish a verdict that contradicts the tree.
origin: "Round 19 (.quay/meta-driver-round.jsonl, ts 2027-01-02T20:26:07.536Z)
  publishes reportRepair evaluated=false with cause
  'carrier-state-not-in-the-closed-set: \"repair-superseded\"', while running
  readReportRepairProjection against the same carrier
  .quay/reports/report-repair-reading.json (readingAt 2027-01-02T15:36:21.111Z,
  state repair-superseded) returns evaluated=true; all six driver kinds report
  scriptStale=true with scriptStaleProcessStartedAt 1798879675046. AC-1127 has
  failed on this cause for 8 consecutive rounds and AC-1129 for 5, so the
  requirement currently has no mechanical judge."
---
