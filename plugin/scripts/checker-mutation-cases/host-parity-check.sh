#!/usr/bin/env bash
# Mutation case for host-parity-check (gap-host-verification-parity, AC1 negative arms).
#
# The checker claims: "a host package that forgets a declared portable skill, a portable skill
# whose body exceeds agy's 24 KB loader limit, or a skill body naming a runtime file the package
# does not carry, is a RED — and a declaration that cannot be read is NOT-EVALUATED (exit 3),
# never a green." This case builds a throwaway repo that satisfies the declarations (including
# `skillRuntimeClosure` and a resolvable runtime reference — without either, the closure arm is
# NOT-EVALUATED and the baseline can never be green), then breaks EACH claim separately and
# restores it, asserting the exact named check (not merely a non-zero exit — a checker that reds
# for any reason proves nothing).
#
# Arms:
#   baseline GREEN                              ⇒ exit 0
#   INJECT: plugin/agy/skills/<name> removed     ⇒ exit 1, `agy.skillsDelivered` RED, count 2/3
#   RESTORE                                      ⇒ exit 0
#   INJECT: a canonical SKILL.md grown > 24000 B ⇒ exit 1, `agy.skillBodyLimit` RED with its size
#   RESTORE                                      ⇒ exit 0
#   INJECT: hosts.json corrupted                 ⇒ exit 3, `hostsJson.readable` NOT-EVALUATED
#   RESTORE                                      ⇒ exit 0
#   INJECT: a referenced runtime .ts removed     ⇒ exit 1, `codex.runtimeClosure` RED, names it
#   RESTORE                                      ⇒ exit 0
#   INJECT: a carrier doc loses its pointer      ⇒ exit 1, `docs.supportedHostPointers` RED, names it
#   RESTORE                                      ⇒ exit 0
#   INJECT: the onboarding guide removed         ⇒ exit 3, `docs.supportedHostPointers` NOT-EVALUATED
#   RESTORE                                      ⇒ exit 0
#
# Exit: 0 = every arm behaved · 3 = stayed-green · 4 = always-red · 2 = red for the WRONG reason /
#       the fixture itself could not run (both are "this case cannot judge the claim", never a pass).
set -u
name="host-parity-check"
workdir="${1:?usage: $name.sh <workdir>}"
checker_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECKER="${checker_dir}/host-parity-check.ts"

# ── the fixture: a repo that ships every surface plugin/hosts.json declares ──────────────────────
rm -rf "${workdir:?}"/* 2>/dev/null
mkdir -p "${workdir}/plugin/skills" "${workdir}/plugin/agy/skills" "${workdir}/plugin/codebuddy" "${workdir}/.codex-plugin" \
         "${workdir}/plugin/.claude-plugin" "${workdir}/packages/quay/src" \
         "${workdir}/packages/quay-native/src" "${workdir}/plugin/scripts"

skill_body() {
  cat <<EOF
# $1

## Host mapping

| invoke | Claude Code | Codex | agy | CodeBuddy |
|---|---|---|---|---|
| \`/$1\` | \`/$1\` | \`\$$1\` | \`/$1\` | \`/$1\` |

Runtime helper: plugin/scripts/runtime-helper.ts
EOF
}

write_fixture() {
  cat > "${workdir}/plugin/hosts.json" <<'EOF'
{
  "portableSkills": [{ "name": "alpha" }, { "name": "beta", "packageName": "quay-beta" }, { "name": "init" }],
  "hostOnlySkills": { "gamma": "Claude Code only — host-tool dependent, not part of the parity claim." },
  "skillRuntimeClosure": {
    "publishedCode": "[$][{](CLAUDE_)?PLUGIN_ROOT[}]/(scripts|gate-scripts)/dist/[A-Za-z0-9_.-]+[.](js|mjs|cjs)",
    "publishedData": "[$][{](CLAUDE_)?PLUGIN_ROOT[}]/(scripts|gate-scripts)/[A-Za-z0-9_.-]+[.](json|yml|yaml|node|wasm)",
    "prePublish": "([$][{](CLAUDE_)?PLUGIN_ROOT[}]|plugin)/(scripts|gate-scripts)/[A-Za-z0-9_.-]+[.]ts"
  },
  "hosts": {
    "claude": { "skills": { "set": "all", "delivery": "plugin" }, "verify": { "cmd": "node plugin/scripts/verify-stub.ts" } },
    "codex": { "skills": { "set": "portable", "delivery": "package", "packageRoot": "skills" }, "verify": { "cmd": "node plugin/scripts/verify-stub.ts" } },
    "agy": { "skillBodyLimitBytes": 24000, "skills": { "set": "portable", "delivery": "package" }, "verify": { "cmd": "node plugin/scripts/verify-stub.ts" } },
    "codebuddy": { "role": "interactive", "skills": { "set": "portable", "delivery": "package", "packageRoot": "skills" }, "verify": { "cmd": "node plugin/scripts/verify-stub.ts" } }
  }
}
EOF
  for _s in alpha beta init gamma; do skill_body "$_s" > "${workdir}/plugin/skills/${_s}/SKILL.md"; done
  for _s in alpha beta init; do mkdir -p "${workdir}/plugin/agy/skills/${_s}"; skill_body "$_s" > "${workdir}/plugin/agy/skills/${_s}/SKILL.md"; done
  printf '{"name":"quay","version":"0.0.0"}\n' > "${workdir}/plugin/.claude-plugin/plugin.json"
  printf '{"mcpServers":{}}\n' > "${workdir}/plugin/.mcp.json"
  printf '{"name":"quay","version":"0.0.0","skills":"./skills/"}\n' > "${workdir}/.codex-plugin/plugin.json"
  printf '{"mcpServers":{}}\n' > "${workdir}/.codex-plugin/.mcp.json"
  printf '{"name":"quay"}\n' > "${workdir}/plugin/agy/plugin.json"
  printf '{"mcpServers":{"quay":{"type":"stdio","command":"node","args":["~/.local/share/quay/quay.js","mcp"]}}}\n' > "${workdir}/plugin/codebuddy/mcp_config.json"
  # CodeBuddy is a PACKAGE-DELIVERY host since 2026-12-15 (task gap-codebuddy-skill-package-parity):
  # the fixture must satisfy the same three surfaces the real package carries, or the baseline is red
  # for the wrong reason and this case can judge nothing (that is how it went always-red once before).
  cp "${workdir}/plugin/codebuddy/mcp_config.json" "${workdir}/plugin/codebuddy/.mcp.json"
  mkdir -p "${workdir}/plugin/codebuddy/.codebuddy-plugin" "${workdir}/plugin/codebuddy/skills"
  printf '{"name":"quay","version":"0.0.0","skills":["./skills/alpha","./skills/beta","./skills/init"]}\n' > "${workdir}/plugin/codebuddy/.codebuddy-plugin/plugin.json"
  for _s in alpha beta init; do
    mkdir -p "${workdir}/plugin/codebuddy/skills/${_s}"
    skill_body "$_s" > "${workdir}/plugin/codebuddy/skills/${_s}/SKILL.md"
  done
  printf '{"mcpServers":{}}\n' > "${workdir}/plugin/agy/mcp_config.json"
  printf 'export const core = 1\n' > "${workdir}/packages/quay/src/index.ts"
  printf 'export const native = 1\n' > "${workdir}/packages/quay-native/src/index.ts"
  printf '# AGENTS\n\nCodex, agy and CodeBuddy both drive quay.\n' > "${workdir}/AGENTS.md"
  printf '# CLAUDE\n' > "${workdir}/CLAUDE.md"
  # Supported-hosts pointers (gap-host-docs-supported-hosts-pointer): three carriers + one
  # readable guide. Without them the pointer arm is NOT-EVALUATED and the baseline cannot be green.
  mkdir -p "${workdir}/docs/references" "${workdir}/plugin/skills/init/references"
  printf '# Host onboarding\n\nfixture guide\n' > "${workdir}/docs/references/host-onboarding-new-coding-agent.md"
  for _doc in README.md plugin/README.md plugin/skills/init/references/host-install.md; do
    printf '# %s\n\nSee docs/references/host-onboarding-new-coding-agent.md.\n' "${_doc}" > "${workdir}/${_doc}"
  done
  printf '#!/usr/bin/env bash\nexit 0\n' > "${workdir}/plugin/scripts/verify-stub.ts"
  printf '#!/usr/bin/env bash\nexit 0\n' > "${workdir}/plugin/scripts/runtime-helper.ts"
  # Check 9 spawns the judged repo's OWN `plugin/scripts/start-drivers.ts` with `--print-cli --json`
  # and judges the readout. The fixture must therefore CARRY that entry point (without it check 9 is
  # NOT-EVALUATED → exit 3 → the baseline can never be green, which is how this case went always-red).
  # The stub answers the readout CONTRACT only; whether a resolution is honest is re-judged by the
  # checker (`exists(entry)`), which is what arm 5 exercises.
  write_start_drivers_stub "${workdir}/plugin/scripts/verify-stub.ts"
}

# The `--print-cli` readout contract: `state` + `entry` (+ `source`). `--cli` wins over the derived
# answer, exactly like the real ladder's first rung.
write_start_drivers_stub() {
  local default_entry="$1" out="${2:-${workdir}/plugin/scripts/start-drivers.ts}"
  cat > "${out}" <<EOF
#!/usr/bin/env node
const argv = process.argv.slice(2)
const val = (flag: string) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null }
const entry = val('--cli') ?? ${default_entry@Q}
process.stdout.write(JSON.stringify({ state: 'resolved', entry, source: 'fixture' }) + '\n')
EOF
  chmod +x "${out}"
}
for _s in alpha beta init gamma; do mkdir -p "${workdir}/plugin/skills/${_s}"; done
write_fixture

run_checker() {
  node --no-warnings --experimental-strip-types "${CHECKER}" --root "${workdir}" 2>&1
}

# The RED must name the claim it exists for; a red for any other reason cannot judge this case.
expect_red_on() {
  local label="$1" check_name="$2" out rc
  out="$(run_checker)"; rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "STAYED-GREEN — ${label}: the injected defect did not redden the checker" >&2
    exit 3
  fi
  if [ "$rc" -ne 1 ]; then
    echo "WRONG-EXIT — ${label}: expected exit 1 (a violation), got ${rc}:\n${out}" >&2
    exit 2
  fi
  if ! printf '%s\n' "$out" | grep -q "FAIL  *${check_name}"; then
    echo "WRONG-REASON — ${label}: exit 1 but ${check_name} was not the failing check:\n${out}" >&2
    exit 2
  fi
}

expect_green() {
  local label="$1" out rc
  out="$(run_checker)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "ALWAYS-RED — ${label}: the restored repo is still RED (exit ${rc}):\n${out}" >&2
    exit 4
  fi
}

expect_green "baseline"

# ── arm 1: a host package that forgets a declared portable skill ─────────────────────────────────
rm -rf "${workdir:?}/plugin/agy/skills/beta"
expect_red_on "agy package missing one declared skill" "agy.skillsDelivered"
run_checker | grep -q '2/3' || { echo "WRONG-REASON — the detail must carry the 2/3 delivered/declared count" >&2; exit 2; }
mkdir -p "${workdir}/plugin/agy/skills/beta"; skill_body beta > "${workdir}/plugin/agy/skills/beta/SKILL.md"
expect_green "after restoring the missing skill"

# ── arm 2: a canonical skill body over agy's 24 KB loader limit ──────────────────────────────────
cp "${workdir}/plugin/skills/alpha/SKILL.md" "${workdir}/alpha.bak"
{ cat "${workdir}/alpha.bak"; printf '\n'; head -c 30000 /dev/zero | tr '\0' 'x'; printf '\n'; } > "${workdir}/plugin/skills/alpha/SKILL.md"
expect_red_on "a portable skill body over 24000 B" "agy.skillBodyLimit"
run_checker | grep -Eq 'alpha\((3[0-9]{4})\)' || { echo "WRONG-REASON — the detail must name the skill and its measured byte count" >&2; exit 2; }
cp "${workdir}/alpha.bak" "${workdir}/plugin/skills/alpha/SKILL.md"
expect_green "after restoring the oversized skill"

# ── arm 3: an unreadable declaration is NOT-EVALUATED, never green ───────────────────────────────
cp "${workdir}/plugin/hosts.json" "${workdir}/hosts.bak"
printf '{ not json at all\n' > "${workdir}/plugin/hosts.json"
out="$(run_checker)"; rc=$?
if [ "$rc" -eq 0 ]; then
  echo "STAYED-GREEN — a corrupt hosts.json still reported PASS" >&2
  exit 3
fi
if [ "$rc" -ne 3 ] || ! printf '%s\n' "$out" | grep -q 'NOT-EVALUATED  *hostsJson.readable'; then
  echo "WRONG-REASON — a corrupt hosts.json must be exit 3 + hostsJson.readable NOT-EVALUATED, got exit ${rc}:\n${out}" >&2
  exit 2
fi
cp "${workdir}/hosts.bak" "${workdir}/plugin/hosts.json"
expect_green "after restoring the declaration"

# ── arm 4: a skill body names a runtime file the package does not carry ─────────────────────────
# The closure is DERIVED from the bodies; removing the referenced file must red THIS claim and
# name the missing relative path (not merely any non-zero exit).
mv "${workdir}/plugin/scripts/runtime-helper.ts" "${workdir}/runtime-helper.bak"
expect_red_on "a skill naming a runtime file the package does not carry" "codex.runtimeClosure"
run_checker | grep -q 'missing: scripts/runtime-helper.ts' || { echo "WRONG-REASON — the failure must name scripts/runtime-helper.ts" >&2; exit 2; }
mv "${workdir}/runtime-helper.bak" "${workdir}/plugin/scripts/runtime-helper.ts"
expect_green "after restoring the runtime file"

# ── arm 5: the CLI readout NAMES a file that does not exist ─────────────────────────────────────
# Check 9 exists because every arm above judges that referenced files EXIST, which is why this
# checker was green on host packages where `/drivers` could not run anything. A readout whose entry
# does not exist must be a RED — that is the difference between "a document says so" and "the
# resolution really lands on a file" (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout AC9).
cp "${workdir}/plugin/scripts/start-drivers.ts" "${workdir}/start-drivers.bak"
write_start_drivers_stub "${workdir}/.quay/definitely-no-such-quay-cli.js" "${workdir}/plugin/scripts/start-drivers.ts"
expect_red_on "a --print-cli readout naming a nonexistent entry" "cli.startDriversResolves"
run_checker | grep -q 'exists=false' || { echo "WRONG-REASON — the detail must report the named entry exists=false" >&2; exit 2; }
cp "${workdir}/start-drivers.bak" "${workdir}/plugin/scripts/start-drivers.ts"
expect_green "after restoring the readout"

# ── arm 6: a carrier doc loses its supported-hosts pointer ───────────────────────────────────────
# The docs may POINT at the onboarding guide; a carrier that stops naming it must red THIS claim,
# and the detail must name that carrier (not the guide, not merely any non-zero exit).
cp "${workdir}/plugin/README.md" "${workdir}/plugin-readme.bak"
printf '# quay plugin\n\nno pointer here\n' > "${workdir}/plugin/README.md"
expect_red_on "a carrier doc without the supported-hosts pointer" "docs.supportedHostPointers"
run_checker | grep -q 'plugin/README.md' || { echo "WRONG-REASON — the failure must name plugin/README.md" >&2; exit 2; }
cp "${workdir}/plugin-readme.bak" "${workdir}/plugin/README.md"
expect_green "after restoring the pointer"

# ── arm 7: the pointer's TARGET disappears ⇒ NOT-EVALUATED, never a silent pass ───────────────────
# "Cannot judge" is a distinct value from "judged and passed" (hard rule 3b): a deleted guide must
# never read like a satisfied pointer.
mv "${workdir}/docs/references/host-onboarding-new-coding-agent.md" "${workdir}/guide.bak"
out="$(run_checker)"; rc=$?
if [ "$rc" -eq 0 ]; then
  echo "STAYED-GREEN — a missing onboarding guide still reported PASS" >&2
  exit 3
fi
if [ "$rc" -ne 3 ] || ! printf '%s\n' "$out" | grep -q 'NOT-EVALUATED  *docs.supportedHostPointers'; then
  echo "WRONG-REASON — a missing guide must be exit 3 + docs.supportedHostPointers NOT-EVALUATED, got exit ${rc}:\n${out}" >&2
  exit 2
fi
mv "${workdir}/guide.bak" "${workdir}/docs/references/host-onboarding-new-coding-agent.md"
expect_green "after restoring the onboarding guide"

exit 0
