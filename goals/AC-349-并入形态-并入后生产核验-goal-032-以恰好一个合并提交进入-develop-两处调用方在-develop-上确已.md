---
id: AC-349
title: 并入形态 + 并入后生产核验：GOAL-032 以恰好一个合并提交进入 develop，两处调用方在 develop 上确已委托给 kernel
status: achieved
kind: criterion
goal: GOAL-032
criterion: |-
  set -u
  root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "NOT-EVALUATED: not inside a git repository" >&2; exit 3; }
  cd "$root"
  pair=$(node -e '(()=>{const fs=require("fs");let s="";try{s=fs.readFileSync(".quay/gate-events.jsonl","utf8")}catch{};let r="";for(const l of s.split("\n")){try{const e=JSON.parse(l);if(e.gate==="goal-merge-result"&&e.item_id==="GOAL-032"&&e.payload&&e.payload.outcome==="landed")r=e.payload.landedSha+" "+e.payload.tipSha}catch{}};process.stdout.write(r)})()')
  [ -n "$pair" ] || { echo "NOT-EVALUATED: GOAL-032 has no landed goal-merge-result yet (post-merge AC)" >&2; exit 3; }
  landed=${pair%% *}; tip=${pair##* }
  fpf=$(mktemp /tmp/goal032-fp.XXXXXX); trap 'rm -f "$fpf"' EXIT
  git rev-list --first-parent develop > "$fpf"
  grep -qx "$landed" "$fpf" || { echo "CAUSE=merge-not-on-first-parent — $landed is not on develop's first-parent chain" >&2; exit 1; }
  [ "$(git rev-list --parents -n1 "$landed" | wc -w)" -eq 3 ] || { echo "CAUSE=not-a-merge-commit — $landed does not have exactly two parents" >&2; exit 1; }
  [ "$(git rev-parse "$landed^2")" = "$(git rev-parse "$tip")" ] || { echo "CAUSE=wrong-second-parent — $landed^2 is not the goal tip $tip" >&2; exit 1; }
  leak=$(git rev-list "$landed^1..$tip" | grep -xF -f "$fpf" | head -1)
  [ -z "$leak" ] || { echo "CAUSE=branch-commit-on-first-parent — goal-branch commit $leak appears on develop's first-parent chain" >&2; exit 1; }
  # ── RE-ANCHOR #2 (AC-349, gap-ac349-forwarding-clause-survived-shim-deletion) ────────────────
  # 第一次重锚把「定义落在哪个文件」改成位置无关，扛住了 35dc5da93 的 core 下沉；但最后一条
  # 「公共导入面 = src 根转发 re-export」原样留在了一个中间态路径上。AC-911（fb1c1a240）合法
  # 退役该中间态并删除 packages/quay/src/criterion-fidelity.ts，判据再次因路径钉转红，代码没有退化。
  # ⇒ 保证与实现落在哪个文件无关，也与那个中间态转发面无关。重锚为位置无关的四条：
  #    ① packages/quay/src 下 `export function parseFidelityVerdict(` 定义恰好一处；
  #    ② 该处【调用】kernel 的 parseBinaryVerdict(（剥整行注释后按调用语法判，import/注释不算）；
  #    ③ 存在生产消费者 import 该规范模块并在代码里调用 criterionFidelityVerdict(；
  #    ④ 已退役的 src 根路径不复活（git cat-file -e develop:<retired> 必须失败）。
  # ⛔ 不重建转发 shim：AC-911 的 retiredSrcRootShims 棘轮与 AC-347 的 criterion 文本都明确禁止。
  # ⛔ 不靠「往某个文件里塞 parseBinaryVerdict 字样」变绿：② 要求的是调用语法。
  fid_defs=$(git grep -l -E '^export function parseFidelityVerdict\(' develop -- packages/quay/src)
  fid_count=$(printf '%s\n' "$fid_defs" | sed '/^$/d' | wc -l)
  [ "$fid_count" -eq 1 ] || { echo "CAUSE=fidelity-not-thin-wrapper-or-duplicated — expected exactly 1 'export function parseFidelityVerdict(' definition under packages/quay/src on develop, found $fid_count" >&2; exit 1; }
  fid_path=${fid_defs#develop:}
  fid_base=$(basename "$fid_path")
  code_only() { grep -vE '^[[:space:]]*(//|/\*|\*)'; }
  git show "develop:$fid_path" | code_only | grep -q 'parseBinaryVerdict(' || { echo "CAUSE=production-not-delegated-fidelity — develop's $fid_path does not CALL the kernel parser in code" >&2; exit 1; }
  # sufficiency 调用方同样以 develop ref 读，不信工作树里的同名文件（同一判定手法）。
  git show develop:plugin/scripts/goal-driver.ts | code_only | grep -q 'parseBinaryVerdict(' || { echo "CAUSE=production-not-delegated-sufficiency — develop's goal-driver.ts does not CALL the kernel parser in code" >&2; exit 1; }
  # 生产消费者：某个 src 模块 import 规范模块，并在代码里调用 criterionFidelityVerdict(。
  consumers=$(git grep -l -E "from ['\"][^'\"]*${fid_base}['\"]" develop -- packages/quay/src | sed 's/^develop://' | grep -v -x -F "$fid_path")
  consumer_hit=
  for c in $consumers; do
    if git show "develop:$c" | code_only | grep -q 'criterionFidelityVerdict('; then consumer_hit=$c; break; fi
  done
  [ -n "$consumer_hit" ] || { echo "CAUSE=fidelity-consumer-detached — no module under packages/quay/src imports $fid_base and CALLS criterionFidelityVerdict(" >&2; exit 1; }
  # 已退役的 src 根转发面不得复活（AC-911 / AC-347 的裁定）。
  if git cat-file -e develop:packages/quay/src/criterion-fidelity.ts 2>/dev/null; then
    echo "CAUSE=retired-src-root-fidelity-shim-resurrected — develop's packages/quay/src/criterion-fidelity.ts exists again (AC-911 retired it)" >&2; exit 1
  fi
  echo "PASS: GOAL-032 landed as exactly one merge commit (second parent = goal tip); develop's single parseFidelityVerdict definition CALLS the kernel parser, goal-driver CALLS it too, a production consumer calls it, and the retired src-root forwarding shim stays absent"
expect: exit 0 = 合并形态正确、develop 上 parseFidelityVerdict
  定义唯一且【调用】kernel、goal-driver 亦【调用】kernel、存在生产消费者调用、已退役的 src 根转发面不复活；exit 1 =
  CAUSE= 指明哪一项（merge-not-on-first-parent | not-a-merge-commit |
  wrong-second-parent | branch-commit-on-first-parent |
  fidelity-not-thin-wrapper-or-duplicated | production-not-delegated-fidelity |
  production-not-delegated-sufficiency | fidelity-consumer-detached |
  retired-src-root-fidelity-shim-resurrected）；exit 3 = 尚未并入（无 landed
  goal-merge-result）或不在 git 仓库
origin: GOAL-032 并入验收，同构 AC-342/AC-345
activatedAt: 2026-10-09T01:55:10.012Z
statusLog:
  - at: 2026-10-09T01:55:10.012Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-10-09T03:14:01.006Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-10-09T01:55:10.011Z
phase: post-merge
---
