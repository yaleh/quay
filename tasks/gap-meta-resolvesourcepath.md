---
id: gap-meta-resolvesourcepath
title: PEC boundary audit pins an exact path into a foreign checkout, so a
  rename in claudecodeui refutes an achieved AC
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1088
---
## Finding
scripts/analysis/pec-001-boundary-audit.mjs resolves every declared carrier by exact path (resolveSourcePath → fs.existsSync(repoRoot/path)); its mustNotRebuild entry and sources[] entry `src:ccui/theme-development-graph` both pin claudecodeui `src/modules/quay/themeDevelopmentGraph.tsx`, which that repo moved to `src/modules/quay/task-history/themeDevelopmentGraph.tsx`, so the arm reports 'exists in neither repository' and AC-1088 is refuted by a rename in a checkout quay does not own.

本轮读数（divergences[1].verdict）= `"fail"`，采于 2026-12-28T07:42:17Z，由 meta-driver 机械采集。
涉及机制关键词：`resolveSourcePath`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node scripts/analysis/pec-001-boundary-audit.mjs --check >/dev/null 2>&1 || { echo "UNMET: the audit is still red on the real checkouts"; exit 1; }
d=$(mktemp -d) || { echo "UNMET: no temp dir"; exit 1; }
node -e 'const fs=require("fs");const a=JSON.parse(fs.readFileSync("docs/analysis/pec-001-boundary-audit.json","utf8"));const e=a.mustNotRebuild.find(x=>typeof x.existingCarrier==="string");if(!e){console.error("UNMET: no mustNotRebuild entry carries an existingCarrier");process.exit(9)}e.existingCarrier="src/modules/quay/__pec_carrier_probe_absent__/probe-absent-carrier.tsx";fs.writeFileSync(process.argv[1],JSON.stringify(a));' "$d/audit.json" || { rm -rf "$d"; exit 1; }
node scripts/analysis/pec-001-boundary-audit.mjs --check --audit "$d/audit.json" >/dev/null 2>&1
rc=$?
rm -rf "$d"
if [ "$rc" -ne 1 ]; then echo "UNMET: a declared carrier that exists nowhere gave exit $rc instead of 1 — the resolution was widened at the cost of fail-closed"; exit 1; fi
echo "both arms hold: real audit green, absent declared carrier still FAIL"` ⇒ Both arms hold: the audit run on the real checkouts is green because the carrier resolves at its current location, and the same audit with a declared carrier that exists nowhere is still red — so resolution was widened without losing falsifiability.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `scripts/analysis/pec-001-boundary-audit.mjs`
- `docs/analysis/pec-001-boundary-audit.json`
- `tasks/gap-meta-resolvesourcepath.md`