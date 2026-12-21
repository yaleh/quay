#!/usr/bin/env bash
# Mutation case for role-carrier-criterion-address-check (AC-1024 of
# gap-ac1024-role-carrier-criterion-address-binding).
#
# The defect: a role-carrier goal criterion binds the template by whatever ADDRESS happened to be live
# when the criterion was written — so when the template moves (69c3bb1e9 moved it out of init.ts into
# init/profiles-carrier.ts) the criterion goes stale while the capability stays intact. The checker
# derives the live home from the facade re-export and reds an un-re-anchored criterion.
#
# Fixture: a hermetic temp root carrying only goals/ + the facade file — no git, no network. The
# facade path, its directory, the accessor symbol and the two role names are read from the CHECKER's
# own declarations instead of being spelled here, so a rename in one place cannot silently make this
# case test nothing.
#
# Phases:
#   baseline        criterion imports the accessor from the facade's live home      → GREEN (0)
#   inject          the same criterion reads the OLD home as a path literal         → RED (1)
#   restore         clean again                                                    → GREEN (0)
#   facade-moved    the facade re-exports a renamed carrier, criterion unchanged    → RED (1) — the
#                   ADDRESS dimension is the one derived from the facade; a hard-coded reader stays
#                   green here, which is why this arm is the delivery's own DoD ablation
#   restore         clean again                                                    → GREEN (0)
#   no-goals-dir    goals/ absent                                                   → NOT-EVALUATED (2), ⛔ never 0
set -u
name="role-carrier-criterion-address-check"
workdir="${1:?usage: $name.sh <workdir>}"
checker_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
checker="${checker_dir}/${name}.ts"

facade_rel="$(sed -n 's/.*export const FACADE_REL = "\([^"]*\)".*/\1/p' "${checker}" | head -n 1)"
facade_dir_rel="$(sed -n 's/.*export const FACADE_DIR_REL = "\([^"]*\)".*/\1/p' "${checker}" | head -n 1)"
accessor="$(sed -n 's/.*export const ACCESSOR_SYMBOL = "\([^"]*\)".*/\1/p' "${checker}" | head -n 1)"
role_names="$(sed -n 's/.*export const ROLE_NAMES = \[\(.*\)\] as const;.*/\1/p' "${checker}" | head -n 1 \
  | grep -o '"[^"]*"' | tr -d '"')"
if [ -z "${facade_rel}" ] || [ -z "${facade_dir_rel}" ] || [ -z "${accessor}" ] || [ -z "${role_names}" ]; then
  echo "INFRASTRUCTURE — could not read FACADE_REL / FACADE_DIR_REL / ACCESSOR_SYMBOL / ROLE_NAMES from ${checker}" >&2
  exit 2
fi

live_spec="./init/profiles-carrier.ts"
live_repo_rel="${facade_dir_rel}/init/profiles-carrier.ts"

write_facade() {  # $1 = the specifier the facade re-exports the accessor from
  mkdir -p "${workdir}/$(dirname "${facade_rel}")"
  printf 'export { %s } from "%s";\n' "${accessor}" "$1" > "${workdir}/${facade_rel}"
}

write_goal() {  # $1 = criterion block text (written as a YAML block scalar, the store's own shape)
  mkdir -p "${workdir}/goals"
  {
    printf -- '---\nid: AC-900\ntitle: fixture\nstatus: active\nkind: criterion\ncriterion: >-\n'
    printf '%s\n' "$1" | sed 's/^/  /'
    printf -- '---\n'
  } > "${workdir}/goals/AC-900-fixture.md"
}

clean_criterion() {
  printf 'node --input-type=module -e '"'"'import { %s } from "./%s"; const t=%s("acme"); %s'"'"'' \
    "${accessor}" "${live_repo_rel}" "${accessor}" 'if(!t)process.exit(1);'
}

literal_criterion() {  # the AC-1013 shape: the OLD home read by path literal, role names present
  local roles=""
  local r
  for r in ${role_names}; do roles="${roles}'${r}',"; done
  printf 'node -e '"'"'const fs=require("fs"); const i=fs.readFileSync("%s","utf8"); const miss=[%s].filter(r=>!i.includes(r)); if(miss.length)process.exit(1)'"'"'' \
    "${facade_rel}" "${roles%,}"
}

checker_cmd() {
  node --no-warnings --experimental-strip-types "${checker}" --root "${workdir}" >/dev/null 2>&1
}

reset_all() {
  rm -rf "${workdir}/goals"
  rm -f "${workdir}/${facade_rel}"
  write_facade "${live_spec}"
}

# GREEN baseline: the criterion imports the accessor from the facade's live home → exit 0.
reset_all
write_goal "$(clean_criterion)"
if checker_cmd; then :; else
  echo "baseline RED on the clean fixture (checker always-red?)" >&2
  exit 4
fi

# INJECT: the criterion reads the template's OLD home by path literal → MUST go RED.
reset_all
write_goal "$(literal_criterion)"
if checker_cmd; then
  echo "STAYED-GREEN — a criterion reading the old init.ts path literal did not redden the checker" >&2
  exit 3
fi

# RESTORE: clean again → GREEN.
reset_all
write_goal "$(clean_criterion)"
if checker_cmd; then :; else
  echo "ALWAYS-RED — restoring the clean fixture after the path-literal inject still reddens the checker" >&2
  exit 4
fi

# FACADE-MOVED: the facade now re-exports a renamed carrier and the criterion was NOT re-anchored
# → the ADDRESS arm must red. This is the arm a hard-coded live-home reader cannot pass (its reading
# is not derived from the facade), so it is what makes the delivery's address judgment a measurement.
reset_all
write_facade "./init/renamed-carrier.ts"
write_goal "$(clean_criterion)"
if checker_cmd; then
  echo "STAYED-GREEN — a facade re-anchor with an un-re-anchored criterion did not redden the address arm (live home is not derived from the facade)" >&2
  exit 3
fi

# RESTORE: clean again → GREEN (final positive).
reset_all
write_goal "$(clean_criterion)"
if checker_cmd; then :; else
  echo "ALWAYS-RED — restoring the clean fixture after the facade-moved inject still reddens the checker" >&2
  exit 4
fi

# NOT-EVALUATED arm: an absent goals/ dir is exit 2, ⛔ never a 0 that reads as "every criterion clean".
rm -rf "${workdir}/goals"
checker_cmd
rc=$?
if [ "${rc}" -eq 2 ]; then :; else
  echo "NOT-EVALUATED arm wrong: an absent goals/ dir exited ${rc} (expected 2) — 「cannot evaluate」 must not wear the shape of a pass" >&2
  exit 4
fi

exit 0
