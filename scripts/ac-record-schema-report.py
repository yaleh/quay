import ast, glob, os, re, sys

schema_text, repo_root, script_path = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(script_path, encoding="utf-8").read()
try:
    import yaml
except Exception:
    print("AC-RECORD-SCHEMA-REPORT: NOT-EVALUATED — pyyaml unavailable, cannot read goals/*.md criterion")
    sys.exit(3)

if not os.path.isdir(os.path.join(repo_root, "goals")):
    print("AC-RECORD-SCHEMA-REPORT: NOT-EVALUATED — no goals/ under %s" % repo_root)
    sys.exit(3)

STRUCTURAL = {"ac", "build_sha", "ts"}
GUARD_RE = re.compile(r"^(?:GOAL-\d+-)?AC-\d+$")


def extract_python(crit):
    """criterion 是 shell 包 python heredoc（python3 - <<'P' … P）⇒ 取出 python 程序原文。"""
    m = re.search(r"<<'?(\w+)'?\n(.*?)\n\1\s*$", crit, re.S | re.M)
    return m.group(2) if m else crit


def _is_ac_read(node):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "get":
        return bool(node.args) and isinstance(node.args[0], ast.Constant) and node.args[0].value == "ac"
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and node.value.id == "r":
        return isinstance(node.slice, ast.Constant) and node.slice.value == "ac"
    return False


def _guard_of(test):
    """`r.get("ac")!="GOAL-…"` / `… or not external(r)` ⇒ 取出该段归属的 AC（按位置，⛔ 不按关键词）。"""
    if isinstance(test, ast.BoolOp):
        for v in test.values:
            g = _guard_of(v)
            if g:
                return g
        return None
    if isinstance(test, ast.UnaryOp):
        return _guard_of(test.operand)
    if isinstance(test, ast.Compare) and len(test.comparators) == 1:
        if _is_ac_read(test.left) and isinstance(test.comparators[0], ast.Constant):
            v = test.comparators[0].value
            if isinstance(v, str) and GUARD_RE.match(v):
                return v
    return None


def _field_read(node):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "get":
        if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
            if node.args[0].value != "ac":
                return node.args[0].value
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name) and node.value.id == "r":
        if isinstance(node.slice, ast.Constant) and isinstance(node.slice.value, str):
            return node.slice.value
    return None


def _keys_on_write_lines(lines):
    """从若干行里取【写入 choke point 调用行】上的字面 JSON 键（按位置，⛔ 不是全文关键词）。"""
    keys, seen = [], set()
    for line in lines:
        if "ac_record_append \"" not in line:
            continue
        for mm in re.finditer(r'\\"([A-Za-z_][A-Za-z0-9_]*)\\"\s*:', line):
            k = mm.group(1)
            if k not in seen:
                seen.add(k)
                keys.append(k)
    return keys


def writer_fields_inline(ac):
    """AC-238 形：记录构造【内联】在调用它的步骤函数里，没有同名的 write_acNNN_record 函数。

    ⛔ 仍按位置判定（硬规则 2）：只在【带写入调用 ∧ 带该 ac 字面量】的行上取键，不是对全文 grep
    字段名——node 内联程序与注释里的字段名都不会被误计。取不到任何一行 ⇒ None（独立取值，
    ⛔ 不与「取到 0 个字段」同形）。
    """
    tok = '\\"ac\\":\\"%s\\"' % ac
    lines = [l for l in src.split("\n") if tok in l]
    if not lines:
        return None
    return _keys_on_write_lines(lines)


def writer_fields(ac):
    """产出侧【实写】的字段集：从 write_acNNN_record 函数体的【落盘那一行】取 JSON 键。

    ⛔ 不是对全文 grep 关键词（硬规则 2 按位置判定）：只认函数体内含落盘调用的那一行，
    这样 node 内联程序里的 `p => …`、注释里的字段名都不会被误计。AC-201 的产出侧函数名不同
    （append_ac201_record），单独按同一个位置谓词处理。AC-238 没有同名函数（构造内联在
    step_upgrade_existing() 里）⇒ 走 writer_fields_inline 的同形位置谓词。
    """
    num = ac.rsplit("-", 1)[1]
    m = re.search(r"^write_ac%s_record\(\)\s*\{(.*?)^\}" % num, src, re.S | re.M)
    if not m:
        m = re.search(r"^append_ac(%s)_record\(\)\s*\{(.*?)^\}" % num, src, re.S | re.M)
        if not m:
            return writer_fields_inline(ac)
        body = m.group(2)
    else:
        body = m.group(1)
    return _keys_on_write_lines(body.split("\n"))


def _pos(n):
    return (n.lineno, n.col_offset)


def scoped_fields(crit):
    """按【位置】把字段读归给守卫它的那个 `r.get("ac")==…` 段。

    ⛔ 守卫不按 `ast.If` 找：criterion 里同一个过滤也可能写成列表推导的 if 子句
    （AC-201 逐字是 `rs=[r for r in rs if r.get("ac")=="GOAL-009-AC-201" and r.get("build_sha") …]`），
    只认 ast.If 会把它整条读成「没有守卫段」⇒ AC-201 恒 NOT-EVALUATED。
    ⇒ 改成对【任意上下文里的 Compare】取位置锚，读按 (lineno, col) 归给最近的前置锚。
    """
    tree = ast.parse(extract_python(crit))
    guards, reads = [], []
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare):
            g = _guard_of(node)
            if g:
                guards.append((_pos(node), g))
        f = _field_read(node)
        if f:
            reads.append((_pos(node), f))
    guards.sort()
    per_ac, shared = {}, []
    for p, f in sorted(reads):
        ac = None
        for gp, ga in guards:
            if gp <= p:
                ac = ga
            else:
                break
        if ac is None:
            if f not in shared:
                shared.append(f)
        else:
            per_ac.setdefault(ac, [])
            if f not in per_ac[ac]:
                per_ac[ac].append(f)
    return per_ac, shared


rows = []
for line in schema_text.split("\n"):
    line = line.strip()
    if not line or line.startswith("#"):
        continue
    parts = line.split()
    rows.append((parts[0], [p.split(":")[0] for p in parts[1:]]))
registered = {r[0] for r in rows}

# 完备性半边（硬规则 5：在某个来源搜不到，只有当该来源完备时才等于「不存在」）：
# 本报告按【声明行】驱动，所以一条 AC 只要整行从声明里消失，它就同时从报告里消失——
# 一个「少了一行」的声明会打印出全绿的报告。⇒ 另从【产出侧】反推：脚本里每个产出函数的
# 落盘行都写着它产出的 ac，凡产出侧存在而声明里没有的 ac ⇒ 报 UNREGISTERED（硬缺陷）。
# gap-ac-record-choke-point-naming-dedup-ac238-bypass：改用【全文件的位置谓词】而不是只扫
# write_acNNN_record 函数体——AC-238 的记录构造内联在 step_upgrade_existing() 里，没有同名函数，
# 只扫函数体它会被整条漏掉（在报告里静默消失，硬规则 3b）。判据仍是「带写入 choke point 调用
# ∧ 带该 ac 字面量的那一行」，⛔ 不是全文 grep 字段名。
# ⛔ 只收 AC id 形态的字面量：通用通道 write_ac_record 的落盘行写的是 `\"ac\":\"$ac\"`（占位符，
# 不是某个 AC），把它当 ac 会报一条恒假的 UNREGISTERED（实测：那次输出里多出 `$ac` 一行）。
PRODUCER_AC_RE = re.compile(r"^GOAL-\d+-AC-\d+$")
producers = {}
for _line in src.split("\n"):
    if "ac_record_append \"" not in _line:
        continue
    for am in re.finditer(r'\\"ac\\":\\"([^"\\]+)\\"', _line):
        if PRODUCER_AC_RE.match(am.group(1)):
            producers[am.group(1)] = True
unregistered = sorted(a for a in producers if a not in registered)

print("AC-RECORD-SCHEMA-REPORT — criterion（判读侧真源）vs AC_RECORD_SCHEMA（产出侧声明）vs writer（产出侧实写）")
print("  criterion 侧：goals/AC-<n>-*.md 的 criterion，AST 取 r.get()/r[] 的读字段，按 `r.get(\"ac\")!=…` 守卫分段")
print("  writer  侧：写入 choke point 调用行上的 JSON 键（按位置取：函数体内落盘那一行，或记录构造内联的步骤函数；⛔ 不是全文 grep 关键词）")
print("  结构字段（每条记录都有，由写入通道注入）：ac build_sha ts")
missing_d = 0    # 判据读、声明缺 ⇒ 写入期闸有洞（AC3 的守卫漏了该字段）——硬缺陷
missing_c = 0    # 判据读、writer 不写 ⇒ 记录看着完整而判据恒 exit 1（本任务要消灭的形态）——硬缺陷
missing_s = 0    # 声明有、writer 不写 ⇒ 写入期会被 ac_record_schema_validate_fragment 拒（AC3）——硬缺陷
surplus = 0      # 声明有、判据不读 ⇒ 多余字段，记录在案，⛔ 不是硬缺陷
unevaluated = 0  # 读不成 ⇒ 独立取值，⛔ 不与「已核对且无差集」同形（硬规则 3b）

for ac, sfields in rows:
    num = ac.rsplit("-", 1)[1]
    # 声明行里的结构字段（如 AC-201 的 build_sha——它由 append_ac201_record 自己补，不经补锚点）
    # 在【写入期】由 ac_record_schema_validate_fragment 照常强制；两向差集只比 AC 专属字段，
    # 否则每一条结构字段都会以「声明有、判据不读」的形态出现在每一行里，把真读数埋掉。
    sfields_ac = [f for f in sfields if f not in STRUCTURAL]
    gs = glob.glob(os.path.join(repo_root, "goals", "AC-%s-*.md" % num))
    if not gs:
        print("  %-18s [NOT-EVALUATED] no goals/AC-%s-*.md — schema=%d" % (ac, num, len(sfields_ac)))
        unevaluated += 1
        continue
    try:
        fm = yaml.safe_load(re.match(r"^---\n(.*?)\n---\n", open(gs[0], encoding="utf-8").read(), re.S).group(1)) or {}
    except Exception as e:
        print("  %-18s [NOT-EVALUATED] frontmatter unreadable: %s" % (ac, e))
        unevaluated += 1
        continue
    try:
        per_ac, shared = scoped_fields(fm.get("criterion") or "")
    except SyntaxError as e:
        print("  %-18s [NOT-EVALUATED] criterion program unparseable: %s" % (ac, e))
        unevaluated += 1
        continue
    own = per_ac.get(ac)
    if own is None:
        print("  %-18s [NOT-EVALUATED] criterion has no `ac == %s` guard segment" % (ac, ac))
        unevaluated += 1
        continue
    cset = [f for f in (own + shared) if f not in STRUCTURAL]
    wset = writer_fields(ac)
    if wset is None:
        print("  %-18s [NOT-EVALUATED] no writer call carrying ac=%s in %s (neither a write_ac%s_record/append_ac%s_record body nor an inline write line)" % (ac, ac, os.path.basename(script_path), num, num))
        unevaluated += 1
        continue
    wset_ac = [f for f in wset if f not in STRUCTURAL]
    # 三侧 {criterion, schema(声明), writer(实写)} 的差集。三侧都要比：只比 criterion↔writer 会漏掉
    # 「判据读、声明缺」这一种——那时 writer 今天恰好还在写，记录看着没问题，但【写入期的闸（AC3）
    # 已经漏了该字段】，下一次改动就能静默放行一条判据永远读不懂的记录（实测：本报告第一版正是
    # 只比了两对，AC1 的可失败控制在它上面取不到假）。
    crit_not_declared = [f for f in cset if f not in sfields_ac]     # 判据读、声明缺 —— 写入期闸有洞
    crit_not_written = [f for f in cset if f not in wset_ac]         # 判据读、writer 不写 —— 恒 exit 1
    decl_not_written = [f for f in sfields_ac if f not in wset_ac]   # 声明有、writer 不写 —— 写入期拒
    surplus_fields = [f for f in dict.fromkeys(sfields_ac + wset_ac) if f not in cset]  # 不读 —— 多余
    hard = bool(crit_not_declared or crit_not_written or decl_not_written)
    tag = "DRIFT" if hard else ("surplus" if surplus_fields else "ok")
    print("  %-18s [%s] criterion=%d schema=%d writer=%d%s"
          % (ac, tag, len(cset), len(sfields_ac), len(wset_ac),
             "" if not shared else "  (含 %d 个判据共享字段)" % len(shared)))
    if crit_not_declared:
        missing_d += 1
        print("      ⚠ 判据读、声明缺（写入期的闸漏了该字段 ⇒ 下次改动可静默放行）: %s" % crit_not_declared)
    if crit_not_written:
        missing_c += 1
        print("      ⚠ 判据读、writer 不写（记录看着完整而判据恒 exit 1）: %s" % crit_not_written)
    if decl_not_written:
        missing_s += 1
        print("      ⚠ 声明有、writer 不写（写入期即被拒，AC3 fail-closed）: %s" % decl_not_written)
    if surplus_fields:
        surplus += 1
        print("      · 声明/实写有、判据不读（多余字段，记录在案，⛔ 不是硬缺陷）: %s" % surplus_fields)
for a in unregistered:
    print("  %-18s [UNREGISTERED] 产出侧存在而 AC_RECORD_SCHEMA 里没有这一行 ⇒ 写入期必被拒（AC3），且本条在报告里会整行消失" % a)
print("AC-RECORD-SCHEMA-REPORT: %d AC registered, %d producer(s) in script, missing(criterion-vs-schema)=%d missing(criterion-vs-writer)=%d missing(schema-vs-writer)=%d surplus=%d unregistered=%d not-evaluated=%d"
      % (len(rows), len(producers), missing_d, missing_c, missing_s, surplus, len(unregistered), unevaluated))
if missing_d or missing_c or missing_s or unregistered:
    sys.exit(1)
sys.exit(3 if unevaluated else 0)
