// @test-group engine
// registry-bare-filename-scan.test.mjs — 裸文件名引用扫描 + 死集重算测试
// (tasks/gap-dead-set-registry-bare-filename-scan, SPEC-plugin-lifecycle-single-bundle-2026-09-02 §12f).
//
// AC1 (扫描器存在 + 按位置): scanCarrier / extractBareFilenameLiterals 只在字符串字面量（非注释）位置
//   命中裸文件名；capability-catalog.sh 显式排除。AC2 (真样本干跑 + 前 3 条): 对真实仓库 quay-deliver.ts
//   的 supervisor-bus-identity.sh 必须命中，且命中内容可打印。DoD 负控制: 把裸文件名引用从清单载体里
//   删掉，脚本应重新落回死集（computeKept 的 before/after 对照）。
//
// 硬规则 2（按位置）: 注释里的 `file: "x.sh"` 不算引用（maskComments 屏蔽注释）。
//
// Run:
//   scripts/test.sh plugin/test/registry-bare-filename-scan.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  KNOWN_SAMPLE,
  KNOWN_SAMPLE_CARRIER,
  EXTRA_KIND_SAMPLES,
  maskComments,
  extractBareFilenameLiterals,
  collectExtraRefs,
  scanCarrier,
  scanBareFilenameRefs,
  listScriptBasenames,
  listCarrierFiles,
  computeKept,
  buildReferenceMap,
  evaluateDelta,
  formatDeltaVerdict,
  collectDeltaFiles,
  resolveDeltaBase,
  isDeltaScanObject,
  scanDeltaObjects,
  runDeltaCanaries,
  EXIT_NOT_EVALUATED,
  main,
} from "../scripts/registry-bare-filename-scan.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

// ── 纯逻辑：按位置命中（注释不算）──────────────────────────────────────────────────────────────────────

test("extractBareFilenameLiterals hits the file: literal, ignores comments and non-matching strings", () => {
  const known = new Set(["supervisor-bus-identity.sh", "other.sh"]);
  const src = [
    '// { name: "supervisor-bus-identity", file: "supervisor-bus-identity.sh" }  // 注释内不算',
    'const x = { file: "supervisor-bus-identity.sh" };',
    'const y = "not-a-script.md";',
  ].join("\n");
  const hits = extractBareFilenameLiterals(src, known);
  assert.equal(hits.length, 1, "only the code-position literal counts, the comment one does not");
  assert.equal(hits[0].value, "supervisor-bus-identity.sh");
  assert.equal(hits[0].line, 2);
  assert.ok(hits[0].snippet.includes('file: "supervisor-bus-identity.sh"'));
});

test("maskComments masks // and /* */ and # but NOT string literals", () => {
  const src = '# c="in-bash-comment.sh"\nconst a = "keep.sh"; // c2="in-line-comment.sh"\n/* c3="in-block-comment.sh" */\n';
  const code = (() => {
    const mask = maskComments(src);
    const chars = [];
    for (let i = 0; i < src.length; i++) chars.push(mask[i] === 1 ? " " : src[i]);
    return chars.join("");
  })();
  assert.ok(code.includes('"keep.sh"'), "string literal preserved");
  assert.ok(!code.includes("in-line-comment.sh"), "// line comment masked");
  assert.ok(!code.includes("in-block-comment.sh"), "/* block comment masked");
  assert.ok(!code.includes("in-bash-comment.sh"), "# bash comment masked");
});

test("scanCarrier detects a bare filename in a code carrier and reports line + snippet", () => {
  const known = new Set(["supervisor-bus-identity.sh"]);
  const src = 'export const MEMBERS = [\n  { name: "x", file: "supervisor-bus-identity.sh" },\n];\n';
  const hits = scanCarrier("plugin/scripts/quay-deliver.ts", src, known);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].script, "supervisor-bus-identity.sh");
  assert.equal(hits[0].carrier.file, "plugin/scripts/quay-deliver.ts");
  assert.equal(hits[0].carrier.line, 2);
});

// ── AC2：真实仓库真样本命中（前 3 条实际内容）────────────────────────────────────────────────────────

test("AC2: real repo — supervisor-bus-identity.sh is bare-filename-referenced by quay-deliver.ts", () => {
  const result = scanBareFilenameRefs(repoRoot);
  const sample = result.refs.find((r) => r.script === KNOWN_SAMPLE);
  assert.ok(sample, `KNOWN_SAMPLE ${KNOWN_SAMPLE} must be found (0 hits = predicate broken, not "no such ref")`);
  const carrier = sample.carriers.find((c) => c.file === KNOWN_SAMPLE_CARRIER);
  assert.ok(carrier, `${KNOWN_SAMPLE} must be referenced by ${KNOWN_SAMPLE_CARRIER}`);
  assert.ok(carrier.snippet.includes(`file: "${KNOWN_SAMPLE}"`), "snippet carries the actual file: literal");
  // AC2 的「打印命中前 3 条」：命中的 carrier 条目可打印、非空。
  for (const c of sample.carriers.slice(0, 3)) {
    assert.ok(c.file.length > 0 && c.line >= 1 && c.snippet.length > 0);
  }
});

test("AC1: the capability-catalog DECLARATION DATA is excluded as a carrier (population description, not usage)", () => {
  const result = scanBareFilenameRefs(repoRoot);
  // 任何脚本的命中 carrier 都不该是那份声明数据 —— 它逐条登记种群里的每个 basename，当引用读会让所有
  // 脚本永远活着（硬规则 4）。该角色 2026-09-19 从 capability-catalog.sh 换到此文件
  // (gap-arch-catalog-declarations-leave-bash)：.sh 成了薄入口，可以（且必须）正常计入载体。
  for (const ref of result.refs) {
    for (const c of ref.carriers) {
      assert.ok(!c.file.endsWith("capability-catalog-declarations.json"),
        `${ref.script} must not be "referenced" by the catalog's declaration data`);
    }
  }
});

// ── 跳过谓词相对 root（gap-registry-scan-skip-predicate-matches-absolute-path）────────────────────────
// 旧缺陷：跳过判定按【绝对路径】逐段匹配 ⇒ root 祖先链里出现禁名段（Claude Code 的 `.claude/worktrees/`
// 同时命中 `worktrees` 与 `.claude`）时，listFiles() 一次都不下降、载体枚举静默归零，fan-in 静态相位
// 以「已知样本找不到」的形式假红。判据钉在【载体枚举数量】这个量上 —— 不是断言某个函数返回值。

/** 同步捕获 process.stdout.write（main 的 --scan --json 输出面）。node:test 顶层用例串行，安全。 */
function captureStdout(fn) {
  const orig = process.stdout.write.bind(process.stdout);
  let out = "";
  process.stdout.write = (chunk) => { out += typeof chunk === "string" ? chunk : chunk.toString(); return true; };
  try { fn(); } finally { process.stdout.write = orig; }
  return out;
}

/** fixture：plugin/scripts/quay-deliver.ts（代码载体）+ sub/registry.json（JSON 载体），共 2 个载体。 */
function buildSkipFixture(root) {
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.mkdirSync(path.join(root, "sub"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
  fs.writeFileSync(
    path.join(root, "plugin", "scripts", "quay-deliver.ts"),
    'export const MEMBERS = [{ name: "x", file: "foo.sh" }];\n',
  );
  fs.writeFileSync(path.join(root, "sub", "registry.json"), '{\n  "scripts": ["foo.sh"]\n}\n');
}

test("AC1/AC4: carrier enumeration does not depend on skip-named segments in the ancestor path", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "registry-skip-ancestor-"));
  try {
    // 同一份 fixture 放在三种祖先路径下：无禁名段 / 含 `worktrees` / 含 `.claude`。
    const plain = path.join(base, "plain", "wt-a", "fixture");
    const worktreesAncestor = path.join(base, "worktrees", "wt-a", "fixture");
    const claudeAncestor = path.join(base, ".claude", "w", "fixture");
    for (const r of [plain, worktreesAncestor, claudeAncestor]) buildSkipFixture(r);

    const expected = 2; // quay-deliver.ts + registry.json（fixture 定义的载体数）
    const plainCount = scanBareFilenameRefs(plain).carrierCount;
    // 非零锚：防止两个 fixture 都枚举成 0 时 0==0 恒真（硬规则 4c 的空转半边）。
    assert.equal(plainCount, expected, "fixture defines exactly two carriers (guards against a vacuous 0==0)");

    for (const [label, root] of [["worktrees", worktreesAncestor], [".claude", claudeAncestor]]) {
      const got = scanBareFilenameRefs(root).carrierCount;
      assert.equal(
        got,
        plainCount,
        `carrier count must not depend on a skip-named segment in the ancestor path (${label}): got ${got}, want ${plainCount}`,
      );
    }

    // `--scan --json` 走的就是 scanBareFilenameRefs；逐字确认 CLI 面同读数。
    const cliJson = captureStdout(() => main(["--scan", "--json", "--root", worktreesAncestor]));
    assert.equal(JSON.parse(cliJson).carrierCount, expected, "--scan --json carrierCount must match under a skip ancestor");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("AC2 negative control: node_modules/dist/vendor below root are still skipped", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-skip-below-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    fs.writeFileSync(path.join(root, "manifest.json"), '{\n  "scripts": ["foo.sh"]\n}\n');
    for (const d of ["node_modules", "dist", "vendor"]) {
      fs.mkdirSync(path.join(root, d), { recursive: true });
      fs.writeFileSync(path.join(root, d, "manifest.json"), '{\n  "scripts": ["foo.sh"]\n}\n');
    }
    const rel = listCarrierFiles(root).map((f) => path.relative(root, f).split(path.sep).join("/")).sort();
    assert.deepEqual(rel, ["manifest.json"], "only the root-level carrier is enumerated");
    for (const d of ["node_modules", "dist", "vendor"]) {
      // 零计数的配套动作：谓词对着一个【已知为真】的样本干跑——磁盘上确有该 .json，跳过才是真跳过。
      assert.ok(
        fs.existsSync(path.join(root, d, "manifest.json")),
        `fixture precondition: ${d}/manifest.json exists on disk (0 must be a real skip, not an absent input)`,
      );
      assert.equal(
        rel.filter((c) => c.split("/").includes(d)).length,
        0,
        `${d}/ below root must remain skipped`,
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── DoD 负控制：删除裸文件名引用 ⇒ 重新落回死集 ────────────────────────────────────────────────────────

test("DoD negative control: deleting the bare-filename ref from a manifest drops the script back into the dead set", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-scan-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    const manifest = path.join(root, "manifest.json");
    fs.writeFileSync(manifest, '{\n  "scripts": ["foo.sh"]\n}\n');

    const scripts = listScriptBasenames(root);
    assert.deepEqual(scripts, ["foo.sh"]);
    const executed = new Map([["foo.sh", 0]]);

    // WITH the bare-filename ref: foo.sh is kept (not in the dead set).
    const refsWith = scanBareFilenameRefs(root).refs;
    assert.equal(refsWith.length, 1);
    assert.equal(refsWith[0].script, "foo.sh");
    const keptWith = computeKept(root, scripts, executed, refsWith, true);
    assert.ok(keptWith.has("foo.sh"), "bare-filename ref keeps the script out of the dead set");

    // DELETE the ref: foo.sh falls back into the dead set.
    fs.writeFileSync(manifest, '{\n  "scripts": []\n}\n');
    const refsWithout = scanBareFilenameRefs(root).refs;
    assert.equal(refsWithout.length, 0);
    const keptWithout = computeKept(root, scripts, executed, refsWithout, true);
    assert.ok(!keptWithout.has("foo.sh"), "with the ref removed the script returns to the dead set");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── 执行形式补认（gap-dead-set-closure-repo-root-call-form-false-positive）─────────────────────────────
// ${repo_root}/plugin/scripts/<name>（run_checker）、path.join(__dirname, "<name>")、$SCRIPT_DIR/<name>
// 三种执行形式此前都被 §12e 闭包漏认，导致执行核真实执行的脚本落进死集（AC158 负控制）。

test("run_checker ${repo_root}/plugin/scripts/<name> survives a # @static-object glob (bash .ts not mangled)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-scan-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    // runner-static-gate.ts 是 bash 语法的 .ts：其 `# @static-object` glob 里的星号斜杠会被只认行注释
    // 与块注释的 stripper 误判为块注释起点，吞掉 run_checker 行（活 checker 假死的根因）。
    fs.writeFileSync(path.join(root, "plugin", "scripts", "runner-static-gate.ts"), [
      "# runner-static-gate.ts — bash, sourced by test.sh",
      '# @static-object plugin/test/ packages/*/test/ experiments/*/test/',
      'run_checker "foo" bash "${repo_root}/plugin/scripts/foo.sh" "${repo_root}"',
    ].join("\n"));
    const scripts = listScriptBasenames(root);
    const bareRefs = scanBareFilenameRefs(root).refs;
    const { referrers } = buildReferenceMap(root, scripts, bareRefs, true);
    const refs = [...(referrers.get("foo.sh") ?? [])].map((f) => path.relative(root, f));
    assert.ok(
      refs.includes("plugin/scripts/runner-static-gate.ts"),
      "run_checker ${repo_root}/plugin/scripts/<name> must hit its caller (0 hits = predicate broken)",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("real repo: live checkers hit their execution-core caller via run_checker / kernel-resolution / $SCRIPT_DIR", () => {
  const scripts = listScriptBasenames(repoRoot);
  const bareRefs = scanBareFilenameRefs(repoRoot).refs;
  const { referrers } = buildReferenceMap(repoRoot, scripts, bareRefs, true);
  const cases = [
    // [script, expected caller] — run_checker / $SCRIPT_DIR / resolveKernelSibling /
    // path.join(resolveKernelPluginRoot()) 四种执行形式各钉一个已知为真样本。
    // （gap-ac225 后 path.join(__dirname) 活样本已迁移为 kernel 锚点，故此样本清单不再含 __dirname 形。）
    ["tmp-leak-pairing-check.sh", "plugin/scripts/runner-static-gate.ts"], // run_checker ${repo_root}/plugin/scripts/<name>
    ["assert-clean-tree.sh", "plugin/scripts/runner-tree-state.ts"], // path.join(resolveKernelPluginRoot(), "scripts", <name>)
    ["provision-verify-worktree.sh", "plugin/scripts/full-suite-runner.ts"], // 同上
    ["full-suite-runner.ts", "plugin/scripts/suite-state-trigger.ts"], // resolveKernelSibling("<name>")
    ["transcript-delivery-check.ts", "plugin/scripts/send-keys-reliable.sh"], // $SCRIPT_DIR/<name>
  ];
  for (const [script, expectedCaller] of cases) {
    const refs = [...(referrers.get(script) ?? [])].map((f) => path.relative(repoRoot, f));
    assert.ok(
      refs.includes(expectedCaller),
      `${script} must be referenced by ${expectedCaller} (got: ${refs.join(", ") || "∅"})`,
    );
  }
});

// ── 四类引用（gap-dead-set-closure-misses-four-reference-kinds）────────────────────────────────────
// §12e 闭包漏认的四类引用进入 collectExtraRefs：① source/. 内建 ② 测试存在性钉 ③ config gate 注册
// ④ wrapper→委托模块。每类各钉一个已知为真样本（硬规则 2）。

test("AC1: all four extra-kind known samples hit their expected carrier in the real repo", () => {
  const scripts = listScriptBasenames(repoRoot);
  const extra = collectExtraRefs(repoRoot, scripts);
  for (const s of EXTRA_KIND_SAMPLES) {
    const hit = extra.find((r) => r.script === s.script && r.kind === s.kind && r.carrier.file === s.carrier);
    assert.ok(hit, `${s.kind} sample ${s.script} must hit ${s.carrier} (0 hits = predicate broken, not "no such ref")`);
    assert.ok(hit.carrier.line >= 1, "carrier carries a real line number");
  }
});

test("kind ① source-builtin keeps a sourced script even when the carrier is not a delivery surface", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-source-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    fs.writeFileSync(path.join(root, "scripts", "test.sh"), 'source "${repo_root}/plugin/scripts/foo.sh"\n');
    const scripts = listScriptBasenames(root);
    const extra = collectExtraRefs(root, scripts);
    const executed = new Map([["foo.sh", 0]]);
    const kept = computeKept(root, scripts, executed, [], false, extra);
    assert.ok(kept.has("foo.sh"), "source-builtin keeps foo.sh alive regardless of carrier delivery-surface status");

    // 负控制：删掉 source 行 ⇒ foo.sh 落回死集。
    fs.writeFileSync(path.join(root, "scripts", "test.sh"), "");
    const extra2 = collectExtraRefs(root, scripts);
    const kept2 = computeKept(root, scripts, executed, [], false, extra2);
    assert.ok(!kept2.has("foo.sh"), "with the source line removed foo.sh returns to the dead set");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("kind ② test-pin keeps a script pinned by a plugin/test file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-testpin-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.mkdirSync(path.join(root, "plugin", "test"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    fs.writeFileSync(path.join(root, "plugin", "test", "foo.test.mjs"), "const p = path.join(scriptsDir, 'foo.sh');\n");
    const scripts = listScriptBasenames(root);
    const extra = collectExtraRefs(root, scripts);
    const executed = new Map([["foo.sh", 0]]);
    const kept = computeKept(root, scripts, executed, [], false, extra);
    assert.ok(kept.has("foo.sh"), "test-pin keeps foo.sh alive");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("kind ③ config-gate keeps a script registered in .quay/config.yml", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-config-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), "#!/usr/bin/env bash\n:\n");
    fs.writeFileSync(
      path.join(root, ".quay", "config.yml"),
      'gates:\n  fixed:\n    - name: x\n      script: "./plugin/scripts/foo.sh"\n',
    );
    const scripts = listScriptBasenames(root);
    const extra = collectExtraRefs(root, scripts);
    const executed = new Map([["foo.sh", 0]]);
    const kept = computeKept(root, scripts, executed, [], false, extra);
    assert.ok(kept.has("foo.sh"), "config-gate keeps foo.sh alive");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── --check 对「样本载体在磁盘上根本不存在」与「载体存在但 collector 扫不到样本」的区分 ──────────────
// (2026-09-15 真机实测：GitHub CI 一个干净 `actions/checkout@v4`，.quay/config.yml 是 gitignored、
// 从未在那种 checkout 里存在过 —— 此前两种态共用同一条 `RED: ... predicate broken`，把「读不到输入」
// 判成了「输入不对」，硬规则 3b。这条固定 CI 会在任何新 clone 上恒红这个回归。)

test("--check: a sample carrier absent from the checkout ⇒ NOT-EVALUATED (exit 3), not RED", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-check-absent-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.mkdirSync(path.join(root, "docs", "analysis"), { recursive: true });
    // KNOWN_SAMPLE 前置：quay-deliver.ts 里真的有 supervisor-bus-identity.sh，且该脚本真的存在于
    // plugin/scripts/ 下 —— 否则 --check 会在更早的「known-sample not found by scan」处就退出，
    // 测不到本条要测的分支。
    fs.writeFileSync(path.join(root, "plugin", "scripts", KNOWN_SAMPLE), "#!/usr/bin/env bash\n:\n");
    fs.writeFileSync(
      path.join(root, "plugin", "scripts", "quay-deliver.ts"),
      `export const MEMBERS = [{ name: "x", file: "${KNOWN_SAMPLE}", kind: "bash" }];\n`,
    );
    // 死集一致性前置：写一份不含任何 dead 项的 dead-set-recomputed.json，让 --check 走到
    // EXTRA_KIND_SAMPLES 那一段（本条要测的分支）。
    fs.writeFileSync(
      path.join(root, "docs", "analysis", "dead-set-recomputed.json"),
      JSON.stringify({ after: { dead: [] } }),
    );
    // 刻意【不】创建 EXTRA_KIND_SAMPLES 第一项的载体（scripts/test.sh）——它在这个 checkout 里
    // 结构上就不存在，与 .quay/config.yml 在一个干净 checkout 里的处境同形。
    assert.ok(
      !fs.existsSync(path.join(root, EXTRA_KIND_SAMPLES[0].carrier)),
      "fixture precondition: the first known-sample carrier is genuinely absent",
    );

    const rc = main(["--check", "--root", root]);
    assert.equal(rc, 3, "an absent sample carrier must read as NOT-EVALUATED (3), never RED (1)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("kind ④ wrapper-delegate keeps the .sh wrapper when its .ts delegate is kept", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-bare-delegate-"));
  try {
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.sh"), 'node "$(dirname "$0")/foo.ts" "$@"\n');
    fs.writeFileSync(path.join(root, "plugin", "scripts", "foo.ts"), "export {};\n");
    const scripts = listScriptBasenames(root);
    const extra = collectExtraRefs(root, scripts);
    // foo.ts 三天内有执行（root 1），foo.sh 无执行 ⇒ 靠 wrapper-delegate 对称边被 foo.ts 拉入。
    const executed = new Map([["foo.ts", 1], ["foo.sh", 0]]);
    const kept = computeKept(root, scripts, executed, [], true, extra);
    assert.ok(kept.has("foo.ts"), "foo.ts kept (executed)");
    assert.ok(kept.has("foo.sh"), "foo.sh kept via wrapper-delegate symmetric edge");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── delta 模式（change 档 / scoped 运行；gap-registry-bare-filename-scan-check-delta-tier-change）──
// 事故形态（canonical-json 2026-12-13）：一条【新增测试】按裸文件名 pin 了死集脚本 ⇒ 全量 suite 的
// whole-store `--check` 在 worker 退出后才红（`RED: referenced script(s) still in dead set`，0 tests
// executed）。delta 模式把同一批判据收窄到【本次改动触及的文件】，让 scoped 门当场红。
// 判据的可取假性由 fixtures 两极钉住：事故形态 ⇒ RED；清掉 pin ⇒ PASS；未触及扫描对象 ⇒ not-applicable。

/** 同步捕获 stdout + stderr（main 的 pass 走 stdout，RED/not-* 走 stderr）。 */
function captureIo(fn) {
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = (chunk) => { out += typeof chunk === "string" ? chunk : chunk.toString(); return true; };
  process.stderr.write = (chunk) => { err += typeof chunk === "string" ? chunk : chunk.toString(); return true; };
  let code;
  try { code = fn(); } finally { process.stdout.write = origOut; process.stderr.write = origErr; }
  return { out, err, code };
}

/** 在 fixture root 里跑一条 git 命令（身份/签名内联，避免依赖宿主 git 配置）。 */
function gitFixture(root, ...args) {
  const r = spawnSync(
    "git",
    ["-C", root, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return (r.stdout ?? "").trim();
}

/**
 * delta fixture：一个最小可判的仓库。
 *  - 脚本全域（含 canary 锚 KNOWN_SAMPLE 与一个【在死集里】的脚本 zz-dead-tool.ts）；
 *  - 四类 extra-kind 样本载体（--check 要求它们全部命中，否则读 NOT-EVALUATED，测不到死集那一段）；
 *  - 已提交死集 docs/analysis/dead-set-recomputed.json（after.dead = [zz-dead-tool.ts]）。
 */
function buildDeltaFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-delta-"));
  const w = (rel, text) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  w(`plugin/scripts/${KNOWN_SAMPLE}`, "#!/usr/bin/env bash\n:\n");
  w("plugin/scripts/zz-dead-tool.ts", "export {};\n");
  w("plugin/scripts/quay-deliver.ts", `export const MEMBERS = [{ name: "x", file: "${KNOWN_SAMPLE}" }];\n`);
  // ① source-builtin / ② test-pin / ③ config-gate / ④ wrapper-delegate 各一个已知为真样本。
  w("plugin/scripts/suite-slot-lib.sh", "#!/usr/bin/env bash\n:\n");
  w("scripts/test.sh", 'source "${repo_root}/plugin/scripts/suite-slot-lib.sh"\n');
  w("plugin/scripts/loadbearing-test-gate.ts", "export {};\n");
  w("plugin/test/plugin-packaging.test.mjs", 'assertExists("loadbearing-test-gate.ts");\n');
  w("plugin/scripts/anti-gaming-guard.sh", "#!/usr/bin/env bash\n:\n");
  w(".quay/config.yml", 'gates:\n  - name: anti-gaming\n    script: "./plugin/scripts/anti-gaming-guard.sh"\n');
  w("plugin/scripts/drivable-workspace-check.ts", "export {};\n");
  w("plugin/scripts/drivable-workspace-check.sh", 'node "$(dirname "$0")/drivable-workspace-check.ts" "$@"\n');
  w("docs/analysis/dead-set-recomputed.json", JSON.stringify({ after: { deadCount: 1, dead: ["zz-dead-tool.ts"] } }));
  gitFixture(root, "init", "-q", "-b", "main");
  gitFixture(root, "add", "-A");
  gitFixture(root, "commit", "-q", "-m", "base");
  return root;
}

test("AC1/AC3: --check-delta reds on the INCIDENT shape (a test pinning a dead-set script) and goes green when the pin is cleared", () => {
  const root = buildDeltaFixture();
  try {
    // 基线：与自身比较 ⇒ 空 delta ⇒ not-applicable（⛔ 不得读成 PASS）。
    assert.equal(evaluateDelta(root, "HEAD").state, "not-applicable", "an empty delta is not-applicable, never a pass");

    // 事故形态：新增测试按裸文件名 pin 了死集脚本。
    fs.writeFileSync(path.join(root, "plugin", "test", "zz-pin.test.mjs"), 'assertExists("zz-dead-tool.ts");\n');
    gitFixture(root, "add", "-A");
    gitFixture(root, "commit", "-q", "-m", "incident shape");

    const red = evaluateDelta(root, "HEAD^");
    assert.equal(red.state, "fail", `delta must red on a dead-set test-pin: ${formatDeltaVerdict(red)}`);
    assert.ok(
      red.violations.some((v) => v.script === "zz-dead-tool.ts" && v.kind === "test-pin" && v.carrier.file === "plugin/test/zz-pin.test.mjs"),
      `the violation must NAME the script AND its carrier: ${JSON.stringify(red.violations)}`,
    );
    const redText = formatDeltaVerdict(red);
    assert.match(redText, /^RED:/);
    assert.match(redText, /zz-dead-tool\.ts/);
    assert.match(redText, /plugin\/test\/zz-pin\.test\.mjs:1/);
    const redCli = captureIo(() => main(["--check-delta", "HEAD^", "--root", root]));
    assert.equal(redCli.code, 1, "the scoped runner reads exit 1 as RED");
    assert.match(redCli.err, /referenced script\(s\) in the dead set/);

    // 清掉 pin ⇒ 同一条 scoped 判定（基线仍是事故前那个提交）变绿。
    fs.writeFileSync(path.join(root, "plugin", "test", "zz-pin.test.mjs"), "assertExists(deriveCarrierFromTree());\n");
    gitFixture(root, "add", "-A");
    gitFixture(root, "commit", "-q", "-m", "drop the bare-filename pin");
    const green = evaluateDelta(root, "HEAD^^");
    assert.equal(green.state, "pass", `after clearing the pin the same delta must pass: ${formatDeltaVerdict(green)}`);
    assert.deepEqual(green.violations, []);
    const greenCli = captureIo(() => main(["--check-delta", "HEAD^^", "--root", root]));
    assert.equal(greenCli.code, 0);
    assert.match(greenCli.out, /^PASS:/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1: an UNCOMMITTED (untracked) pin is part of the delta — the scoped gate runs before the commit", () => {
  const root = buildDeltaFixture();
  try {
    fs.writeFileSync(path.join(root, "plugin", "test", "zz-uncommitted.test.mjs"), 'assertExists("zz-dead-tool.ts");\n');
    // 已提交 diff 为空；delta 的唯一来源是 untracked 文件（--exclude-standard 保证 gitignored 不入内）。
    const v = evaluateDelta(root, "HEAD");
    assert.equal(v.committed, 0, "fixture precondition: nothing committed since the base");
    assert.equal(v.untracked, 1, "the untracked file must be counted as part of the delta");
    assert.equal(v.state, "fail", `an uncommitted pin must still red: ${formatDeltaVerdict(v)}`);
    assert.ok(v.violations.some((x) => x.carrier.file === "plugin/test/zz-uncommitted.test.mjs"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC3: a delta that touches NO scan object reads not-applicable (exit 3), never shaped like PASS", () => {
  const root = buildDeltaFixture();
  try {
    fs.writeFileSync(path.join(root, "docs", "notes.md"), "# notes\n");
    gitFixture(root, "add", "-A");
    gitFixture(root, "commit", "-q", "-m", "doc-only");
    const v = evaluateDelta(root, "HEAD^");
    assert.equal(v.state, "not-applicable", `a doc-only delta judges nothing: ${formatDeltaVerdict(v)}`);
    assert.equal(v.scannedFiles.length, 0);
    const text = formatDeltaVerdict(v);
    assert.match(text, /^not-applicable:/);
    assert.ok(!text.includes("PASS:"), "the not-applicable reading must NOT carry the PASS token");
    const cli = captureIo(() => main(["--check-delta", "HEAD^", "--root", root]));
    assert.equal(cli.code, EXIT_NOT_EVALUATED, "not-applicable is the NOT-EVALUATED exit class (3)");
    assert.equal(EXIT_NOT_EVALUATED, 3, "the constant tracks checker-cost-lib's RUN_CHECKER_EXIT_NOT_EVALUATED");
    assert.match(cli.err, /^not-applicable:/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1: the delta predicate's positive sample CAN fail (a broken universe reads RED, not 0 refs)", () => {
  // 零计数配套动作的另一半：谓词对着一个【已知为真】的样本干跑，且在【样本缺席】时真的取假。
  const empty = runDeltaCanaries(new Set());
  assert.equal(empty.length, 2, "both arms (bare-carrier + test-pin) must run");
  assert.ok(empty.every((c) => c.ok === false), `an empty universe must fail every canary: ${JSON.stringify(empty)}`);
  const withSample = runDeltaCanaries(new Set([KNOWN_SAMPLE]));
  assert.ok(withSample.every((c) => c.ok), `the canary must pass on a universe that contains the sample: ${JSON.stringify(withSample)}`);

  // 端到端：一个【适用】的 delta 在缺样本的树里不得被判绿（坏谓词不能伪装成 0 引用）。
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "registry-delta-nocanary-"));
  try {
    const w = (rel, text) => {
      const abs = path.join(root, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text);
    };
    w("plugin/scripts/zz-dead-tool.ts", "export {};\n");
    w("docs/analysis/dead-set-recomputed.json", JSON.stringify({ after: { deadCount: 1, dead: ["zz-dead-tool.ts"] } }));
    gitFixture(root, "init", "-q", "-b", "main");
    gitFixture(root, "add", "-A");
    gitFixture(root, "commit", "-q", "-m", "base");
    w("plugin/test/zz-pin.test.mjs", 'assertExists("zz-dead-tool.ts");\n');
    gitFixture(root, "add", "-A");
    gitFixture(root, "commit", "-q", "-m", "pin in a tree without the canary anchor");
    const v = evaluateDelta(root, "HEAD^");
    assert.equal(v.state, "fail", `a broken canary must red, not pass: ${formatDeltaVerdict(v)}`);
    assert.match(v.reason, /canary/);
    assert.equal(captureIo(() => main(["--check-delta", "HEAD^", "--root", root])).code, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1: base auto-resolution, and an unresolvable base is an INDEPENDENT not-evaluated reading", () => {
  const root = buildDeltaFixture();
  try {
    const b = resolveDeltaBase(root);
    assert.ok(b, "the fixture has a main branch, so a base must resolve");
    assert.equal(b.ref, "main", "develop is absent in the fixture ⇒ the next candidate (main) wins");
    const auto = evaluateDelta(root);
    assert.equal(auto.base, "main", "no --check-delta value ⇒ the base is auto-resolved, never invented");
    assert.equal(auto.baseSha, b.sha);

    const bad = evaluateDelta(root, "no-such-ref-xyz");
    assert.equal(bad.state, "not-evaluated", `an unresolvable base cannot be judged: ${formatDeltaVerdict(bad)}`);
    assert.match(formatDeltaVerdict(bad), /^NOT-EVALUATED:/);
    assert.equal(captureIo(() => main(["--check-delta", "no-such-ref-xyz", "--root", root])).code, EXIT_NOT_EVALUATED);
    // `--check-delta --root <dir>`: the base is NOT `--root`. Both layers say so now — flagValue reads
    // a `--`-prefixed next token as no value (finding `flagvalue-dup`), and this caller keeps its own
    // guard for the blank-string spelling. End-to-end, the base stays auto-resolved.
    const noValue = captureIo(() => main(["--check-delta", "--root", root]));
    assert.equal(noValue.code, EXIT_NOT_EVALUATED, "an empty delta under the auto-resolved base is not-applicable, not a usage error");
    assert.match(noValue.err, /not-applicable: .*base=main@/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("isDeltaScanObject: root-under-skip-dir paths are NOT scan objects; .quay/config.yml is the config-gate exception", () => {
  // 已知为真的样本（同一个谓词的非零锚）：仓库根的 markdown 会被 whole-store 的 walk 读到。
  assert.equal(isDeltaScanObject("README.md"), true);
  assert.equal(isDeltaScanObject("plugin/test/a.test.mjs"), true);
  assert.equal(isDeltaScanObject("plugin/scripts/quay-deliver.ts"), true);
  assert.equal(isDeltaScanObject("manifest.json"), true);
  // 根级非载体 JSON 与 listCarrierFiles 的排除一致（不是扫描对象 ⇒ not-applicable，而非空 PASS）
  assert.equal(isDeltaScanObject("package.json"), false);
  assert.equal(isDeltaScanObject("package-lock.json"), false);
  assert.equal(isDeltaScanObject("tsconfig.json"), false);
  // 跳过集：tasks/ docs/ experiments/ packages/ .claude/ vendor/ dist/ archive/ …
  assert.equal(isDeltaScanObject("tasks/x.md"), false);
  assert.equal(isDeltaScanObject("docs/analysis/dead-set-recomputed.json"), false);
  assert.equal(isDeltaScanObject("packages/quay/src/x.ts"), false);
  // config-gate 例外（walk 跳过 .quay/，但 config 分支单独读它）
  assert.equal(isDeltaScanObject(".quay/config.yml"), true);
  // 显式排除的登记处：声明数据不是引用；本扫描器自身不是载体
  assert.equal(isDeltaScanObject("plugin/scripts/capability-catalog-declarations.json"), false);
  assert.equal(isDeltaScanObject("plugin/scripts/registry-bare-filename-scan.ts"), false);
});

test("AC3: --check (whole-store) behaviour is UNCHANGED on the same fixture: 0 consistent / 1 on an injected dead reference", () => {
  const root = buildDeltaFixture();
  try {
    const deadPath = path.join(root, "docs", "analysis", "dead-set-recomputed.json");
    assert.equal(captureIo(() => main(["--check", "--root", root])).code, 0, "consistent dead set ⇒ PASS");
    fs.writeFileSync(deadPath, JSON.stringify({ after: { deadCount: 2, dead: ["zz-dead-tool.ts", KNOWN_SAMPLE] } }));
    const red = captureIo(() => main(["--check", "--root", root]));
    assert.equal(red.code, 1, "a bare-filename-referenced script in the dead set must still red the whole-store check");
    assert.match(red.err, /referenced script\(s\) still in dead set/);
    fs.writeFileSync(deadPath, JSON.stringify({ after: { deadCount: 1, dead: ["zz-dead-tool.ts"] } }));
    assert.equal(captureIo(() => main(["--check", "--root", root])).code, 0, "restoring the dead set restores PASS");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1: scanDeltaObjects collects the same four extra-kind carriers from delta files (no second predicate)", () => {
  const root = buildDeltaFixture();
  try {
    const scan = scanDeltaObjects(root, [
      "scripts/test.sh",                                   // ① source-builtin
      "plugin/test/plugin-packaging.test.mjs",             // ② test-pin
      ".quay/config.yml",                                  // ③ config-gate
      "plugin/scripts/drivable-workspace-check.sh",        // ④ wrapper-delegate (delta 侧方向)
      "plugin/scripts/quay-deliver.ts",                    // 裸文件名载体
      "docs/analysis/dead-set-recomputed.json",            // 跳过集 ⇒ 不是扫描对象
    ]);
    const kinds = new Set(scan.extraRefs.map((r) => r.kind));
    for (const k of ["source-builtin", "test-pin", "config-gate", "wrapper-delegate"]) {
      assert.ok(kinds.has(k), `${k} must be collected from a delta file too (got: ${[...kinds].join(", ")})`);
    }
    assert.ok(scan.refs.some((r) => r.script === KNOWN_SAMPLE), "the bare-filename carrier is collected from the delta");
    assert.ok(!scan.scannedFiles.includes("docs/analysis/dead-set-recomputed.json"), "a skip-dir path is never a scan object");
    // 干净树 ⇒ 空 delta（零读数的配套动作：随后写入一个 untracked 文件，同一读数必须变成 1）。
    const clean = collectDeltaFiles(root, "HEAD");
    assert.equal(clean.ok, true);
    assert.deepEqual(clean.files, [], "a clean tree has an empty delta");
    fs.writeFileSync(path.join(root, "plugin", "test", "zz-new.test.mjs"), "export {};\n");
    const after = collectDeltaFiles(root, "HEAD");
    assert.deepEqual(after.files, ["plugin/test/zz-new.test.mjs"], "the untracked file enters the delta");
    assert.equal(after.untracked, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("parity: a TEST file whose basename carries the registry signal is a test-pin, NOT a bare-filename carrier", () => {
  // listCarrierFiles excludes TEST_FILE_RE basenames from the CODE-carrier arm; the delta pass must
  // apply the same exclusion, or one test pin is read twice (bare-carrier AND test-pin) and the delta
  // judgement stops agreeing with the whole-store one (hard rule 5b).
  const root = buildDeltaFixture();
  try {
    const rel = "plugin/test/zz-registry-catalog.test.mjs";
    fs.writeFileSync(path.join(root, rel), 'pin("zz-dead-tool.ts");\n');
    const scan = scanDeltaObjects(root, [rel]);
    assert.deepEqual(scan.refs, [], "a test file is never a bare-filename carrier");
    assert.ok(
      scan.extraRefs.some((r) => r.kind === "test-pin" && r.script === "zz-dead-tool.ts"),
      "the pin is still collected — through the test-pin arm",
    );
    // whole-store parity: listCarrierFiles never lists it either.
    assert.ok(!listCarrierFiles(root).some((f) => f.endsWith(rel)), "listCarrierFiles agrees (parity anchor)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
