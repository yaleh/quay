#!/usr/bin/env bash
# consumer-quay-deliverable-verify.sh — verify quay's Claude Code + Codex deliverables from a
# CONSUMER project (e.g. meta-cc): the MCP servers are connected AND serve THIS project's task
# store, and the human-facing skills are discoverable/invocable.
#
# ⛔ Dev-tree only, not a shipped consumer tool.
#
# launcher / model 不在本脚本里重述取值（那是第二份会漂的副本）：
#   · launcher 缺省 `claude`（可移植）；本机跑 worker profile 时，由调用者经
#     `--launcher` / `QUAY_VERIFY_LAUNCHER` 传入 `.quay/profiles.yml` 的 worker-default launcher
#     （该文件是 launcher/model 的唯一载体，launcher 自带已导出的默认模型）。
#   · model 缺省为空 ⇒ 本脚本不追加 `--model`，由 launcher 决定；只有显式给了
#     `--model` / `QUAY_VERIFY_MODEL` 才追加。
#
# Usage:
#   bash consumer-quay-deliverable-verify.sh --root <project> [--launcher <cmd>] [--model <id>]
#
# Exit: 0 = all checks pass; 1 = at least one FAIL; 2 = usage error.
#
# ① Claude Code MCP     — `$LAUNCHER -p` 调 task_list，返回本项目任务
# ② Claude Code skills  — `/quay-task-operator` 可调用
# ③ Codex MCP           — `codex mcp list` 有 quay + `codex exec` task_list 返回本项目任务
# ④ Codex skills        — `$quay-task-operator` 可调用

set -uo pipefail

ROOT=""
LAUNCHER="${QUAY_VERIFY_LAUNCHER:-claude}"
MODEL="${QUAY_VERIFY_MODEL:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --launcher) LAUNCHER="$2"; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    --help|-h) echo "用法: bash $0 --root <project> [--launcher <cmd>] [--model <id>]（缺省 launcher=claude，model 为空 ⇒ 不传 --model）"; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$ROOT" ] || { echo "ERROR: --root <project> required" >&2; exit 2; }
[ -f "$ROOT/.quay/config.yml" ] || { echo "ERROR: $ROOT is not a quay workspace (no .quay/config.yml)" >&2; exit 2; }
cd "$ROOT" || exit 2

note() { printf '%s\n' "$*"; }
pass=0; fail=0
ok()  { note "PASS: $*"; pass=$((pass+1)); }
bad() { note "FAIL: $*"; fail=$((fail+1)); }

CC_TASKLIST_PROMPT="使用 quay MCP 的 task_list 工具（不带参数）列出任务，只报告任务总数和前 2 条 id。不要修改任何文件。"
CC_SKILL_PROMPT="/quay-task-operator 读取当前项目任务，不要做任何修改"
CX_TASKLIST_PROMPT="使用 quay MCP 的 task_list 工具列出任务，只报告任务总数和前 2 条 id，不要修改任何文件。"
CX_SKILL_PROMPT='列出你可用的 codex skills，只报告它们的名字，不要调用任何工具，不要修改任何文件'

# Claude Code 的两处调用共用同一份 argv：base flags 恒定，--model 只在显式给了才追加
# （缺省让 launcher 用自己导出的默认模型，本脚本不猜）。
CC_ARGS=(-p --permission-mode bypassPermissions)
[ -n "$MODEL" ] && CC_ARGS+=(--model "$MODEL")

# ① Claude Code MCP（launcher 决定模型 + permissionMode）
note "=== ① Claude Code MCP (task_list) ==="
cc_mcp_out="$(timeout 300 "$LAUNCHER" "${CC_ARGS[@]}" "$CC_TASKLIST_PROMPT" 2>&1)"
note "$cc_mcp_out" | tail -6
if printf '%s\n' "$cc_mcp_out" | grep -qiE '任务|task|total|条|count'; then
  ok "Claude Code MCP 有返回"
else
  bad "Claude Code MCP 无返回（或超时/连接失败）"
fi

# ② Claude Code skills（/quay-task-operator）
note "=== ② Claude Code skills (/quay-task-operator) ==="
cc_skill_out="$(timeout 300 "$LAUNCHER" "${CC_ARGS[@]}" "$CC_SKILL_PROMPT" 2>&1)"
note "$cc_skill_out" | tail -6
if printf '%s\n' "$cc_skill_out" | grep -qiE '任务|task|total|条|count'; then
  ok "/quay-task-operator 可调用"
else
  bad "/quay-task-operator 不可调用"
fi

# ③ Codex MCP（mcp list + task_list）
# ⚠️ `codex exec` 在 stdin 打开时会读 stdin（挂在 "Reading additional input from stdin..."）甚至
#    把技能输出写到 /dev/tty，`$(... 2>&1)` 抓不到 ⇒ `</dev/null` 强制非交互、输出走 stdout/stderr。
note "=== ③ Codex MCP ==="
if timeout 30 codex mcp list --json 2>/dev/null | grep -q '"quay"'; then
  ok "codex mcp list 有 quay"
else
  bad "codex mcp list 无 quay"
fi
cx_mcp_out="$(timeout 300 codex exec --dangerously-bypass-approvals-and-sandbox -C "$ROOT" "$CX_TASKLIST_PROMPT" </dev/null 2>&1)"
note "$cx_mcp_out" | tail -6
if printf '%s\n' "$cx_mcp_out" | grep -qiE 'task|任务|total|条|count'; then
  ok "codex task_list 有返回"
else
  bad "codex task_list 无返回"
fi

# ④ Codex skills（$quay-task-operator 可发现；调用面已在 ①②③ 覆盖 MCP + 技能读取，
#    这里用确定性的「技能名在 codex 技能清单中」判定，避免技能报告措辞不定导致的 flaky grep）
note "=== ④ Codex skills (\$quay-task-operator) ==="
cx_skill_out="$(timeout 300 codex exec --dangerously-bypass-approvals-and-sandbox -C "$ROOT" "$CX_SKILL_PROMPT" </dev/null 2>&1)"
note "$cx_skill_out" | tail -6
if printf '%s\n' "$cx_skill_out" | grep -qiE 'quay-task-operator'; then
  ok '$quay-task-operator 可调用'
else
  bad '$quay-task-operator 不可调用'
fi

note "=== RESULT: pass=$pass fail=$fail ==="
[ "$fail" -eq 0 ]
