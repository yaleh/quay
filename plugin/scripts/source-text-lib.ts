// source-text-lib.ts — the shared PURE source-text primitives for plugin/scripts checkers.
//
// Why this module exists: a semantic-dedup-scan pass (.quay/routine-findings.jsonl, finding
// `firstargregion-stripshellcomments`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1789322638156`) found two functions that had each been written twice with
// IDENTICAL algorithms, differing only in brace layout / parameter order — the byte-size gap that
// made them look diverged was formatting:
//   firstArgRegion      task-file-bypass-check.ts  / test-isolation-check.ts
//   stripShellComments  adr016-screen-use-check.ts / dead-code-after-return-check.ts
// A 硬规则 5b sweep of the same carrier (`plugin/scripts/*.ts`) then found a third pair of the same
// family, byte-identical down to the body (only the doc comments differed):
//   stripComments       registry-bare-filename-scan.ts / runtime-usage-inventory.ts
// All three now exist here once.
//
// A LATER pass of the same routine (finding `lineof-lineat`, runId
// `semantic-dedup-scan-1790028867335`) found the same pattern again in the position/slice family —
// lineOf / lineAt (11 live copies, 2 names), snippetOf / snippetAt, and the one-line relOf wrapper —
// and those now exist here once too (see the second block at the bottom of this file).
//
// A THIRD pass (finding `codeonlytext-two-copies`, runId `semantic-dedup-scan-1790218481576`) found
// the comment-mask pair — maskComments (3 byte-agreeing copies, only two of them named by the
// finding) and codeOnlyText (2) — and those now exist here once too (third block at the bottom).
//
// A FOURTH pass, from a DIFFERENT routine (`architecture-analysis`, finding
// `dup-last-suite-start-offset-divergent-regex`, runId `architecture-analysis-1792940968187`), found
// one marker-slicing rule written 3x across 2 carriers with 2 regex spellings — lastSuiteStartOffset
// in measure-trend-check.ts + pre-verified-round-record.ts + fan-in-execute.js's FIX_SCOPE_GATE.
// It now exists here once (fourth block at the bottom), because the two spellings DISAGREE on a bare
// marker line at EOF: the divergence is a real behavior difference, not formatting.
//
// ⛔ What this module deliberately does NOT do: give the three comment/region primitives ONE
// semantics. Two of them strip
// comments of two DIFFERENT languages, and that difference is load-bearing, not cosmetic:
//   • stripShellComments — `#`-to-EOL, quote-aware, and NO block comments. Shell only. It must not
//     be pointed at a .ts file: a `//`-comment or a string literal there survives it
//     (adr016-screen-use-check.ts documents that scoping decision) — a checker that judges the
//     wrong positions returns the "pass" shape (硬规则 3b).
//   • stripComments — slash-slash line comments plus slash-star block comments, deliberately NOT
//     quote-aware; it is retained as a cheap pre-filter for import-specifier scanning,
//     where a string literal containing an import clause is an accepted, documented false positive.
//   • firstArgRegion — not a stripper at all: it walks a mask (buildNonCodeMask, checker-lib.ts)
//     plus a balanced region to locate the FIRST argument span of a call site.
// Collapsing any two would silently change WHICH positions a checker judges. See
// plugin/test/source-text-lib.test.mjs for the control that pins the two strippers apart.

/** Strip shell line comments (`#` to end of line) that are outside single/double quotes. A comment
 *  mentioning `capture-pane | md5sum` must never satisfy the detector (same comment-vs-code
 *  principle as test-framework-policy-check's non-code mask). Heredoc bodies are not fully modeled —
 *  the scan excludes checker-mutation-cases (the only place heredocs embed the anti-pattern), so
 *  the residual risk is accepted and documented. */
export function stripShellComments(src: string): string {
  const out: string[] = [];
  for (const rawLine of src.split("\n")) {
    let inS = false;
    let inD = false;
    let outLine = "";
    for (let i = 0; i < rawLine.length; i++) {
      const c = rawLine[i];
      if (inS) {
        outLine += c;
        if (c === "'") inS = false;
        continue;
      }
      if (inD) {
        outLine += c;
        if (c === "\\") { outLine += rawLine[i + 1] ?? ""; i++; continue; }
        if (c === '"') inD = false;
        continue;
      }
      if (c === "'") { inS = true; outLine += c; continue; }
      if (c === '"') { inD = true; outLine += c; continue; }
      if (c === "#" && (i === 0 || /\s/.test(rawLine[i - 1]))) break; // line comment
      outLine += c;
    }
    out.push(outLine);
  }
  return out.join("\n");
}

/** Remove slash-slash line comments and slash-star block comments. NAIVE BY DESIGN — it is not
 *  quote-aware, so a comment marker inside a string literal is treated as a real comment. Callers
 *  use it only as a pre-filter where that is acceptable (import-specifier extraction: a string
 *  literal containing an import clause is an accepted, documented false positive); for
 *  position-sensitive judgment use checker-lib.ts#buildNonCodeMask, which models strings and regex
 *  literals too.
 *
 *  ⛔ Not a substitute for stripShellComments on bash-syntax `.ts` (e.g. runner-static-gate.ts,
 *  `source`d by scripts/test.sh): a `# @static-object …` line whose glob contains a slash-star
 *  sequence is read as a block-comment start and swallows the following line.
 *  registry-bare-filename-scan.ts's maskComments-based `stripCommentsIncludingHash` is the variant
 *  that handles that case. */
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    if (src[i] === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (src[i] === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
    } else {
      out += src[i];
      i++;
    }
  }
  return out;
}

/** Region [start,end) of the FIRST argument of a call whose `(` is at `openIdx` (`region` = the
 *  balanced-paren span of that call, i.e. `src.slice(openIdx, closeIdx + 1)`; `mask` is
 *  buildNonCodeMask(src) and is indexed ABSOLUTELY). Nested parens/brackets/braces are tracked so a
 *  comma inside them never reads as the argument separator, and masked (string/comment) positions
 *  are skipped so a comma inside a string literal never does either. Returns the span up to the
 *  first top-level comma, or up to the closing paren for a single-argument call. */
export function firstArgRegion(src: string, mask: Uint8Array, openIdx: number, region: string): [number, number] {
  const endBound = openIdx + region.length;
  let depth = 0;
  for (let i = openIdx + 1; i < endBound; i++) {
    if (mask[i] !== 0) continue;
    const c = src[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) return [openIdx + 1, i];
      depth--;
    } else if (c === "," && depth === 0) return [openIdx + 1, i];
  }
  return [openIdx + 1, endBound - 1];
}

// ── 位置 / 切片原语（第二轮同族抽库）────────────────────────────────────────────────────────────
//
// PROVENANCE: the semantic-dedup-scan routine's next pass (.quay/routine-findings.jsonl, finding
// `lineof-lineat`, runId `semantic-dedup-scan-1790028867335`, suggestedAction `extract`) found FIVE
// byte-identical 1-based newline counters split across TWO names (lineOf x2 / lineAt x3), with the
// same body reaching ELEVEN live copies repo-wide once the `index`-parameter and brace variants are
// counted — including a PRIVATE unexported one in checker-lib.ts, the very module that already
// exports the code-position primitives these counters feed. The family repeats with snippetOf /
// snippetAt and with the one-line `relOf` wrapper.
//
// ⛔ WHY HERE AND NOT checker-lib.ts (the 判定-side primitives library): checker-lib.test.mjs pins
// that module to FOUR primitives, ALL of them 判定-side (matchAtCommandPosition / buildNonCodeMask /
// enumerativeExistence / hasMatchAtCommandPosition); checker-io.ts records the same reading
// (「先读 checker-lib.test.mjs」) as the reason it stayed out. A line number (or a trimmed line of
// context) is not a judgment — it is a PURE SOURCE-TEXT transform, which is exactly this module's
// declared scope. checker-lib.ts imports lineOf/colOf from here for its own hit reports; the edge is
// one-way (this module imports NOTHING), so no import cycle is created.
//
// ⛔ WHAT IS DELIBERATELY *NOT* UNIFIED (same discipline as the two strippers above): the `snippet`
// family is ONE function with an OPTIONAL width bound, not two. `snippetAt(src, idx, len)` and
// `snippetOf(src, idx)` differed ONLY by a truncation the former applied unconditionally; folding
// them required no semantic choice, because `maxLen = Infinity` reproduces the unbounded body
// exactly. ⛔ `Infinity` rather than a large literal — "big enough on this machine" is a
// host-dependent constant, not an absence of a bound (硬规则 4 推论二).

/** `idx` 在 `src` 里的 1-based 行号（按 `\n` 计数；`lineOf` 与历史名 `lineAt` 是同一个量，
 *  只保留一个名字 —— 两个名字本身就是 finding 报出的「rename signal」）。 */
export function lineOf(src: string, idx: number): number {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === "\n") line++;
  return line;
}

/** `idx` 在 `src` 里的 1-based 列号（行内偏移，`\n` 自身记为下一行的第 1 列）。 */
export function colOf(src: string, idx: number): number {
  return idx - src.lastIndexOf("\n", idx);
}

/** `idx` 所在整行的 trimmed 文本（报告里给出命中上下文）。
 *  `maxLen` 给定且该行更长时，截断为前 `maxLen - 3` 个字符 + `...`（总长恰为 `maxLen`）；
 *  不传 = 不截断（`Infinity`，结构性无上限，不是某个"够大"的字面量）。 */
export function snippetOf(src: string, idx: number, maxLen = Infinity): string {
  let start = idx;
  while (start > 0 && src[start - 1] !== "\n") start--;
  let end = idx;
  while (end < src.length && src[end] !== "\n") end++;
  const line = src.slice(start, end).trim();
  return line.length > maxLen ? `${line.slice(0, maxLen - 3)}...` : line;
}

// ── 注释掩码 / 「仅代码」文本（第三轮同族抽库）──────────────────────────────────────────────────
//
// PROVENANCE: the semantic-dedup-scan routine's next pass (.quay/routine-findings.jsonl, finding
// `codeonlytext-two-copies`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1790218481576`, suggestedAction `extract`) reported `codeOnlyText` as
// byte-identical in fan-in-workflow-retirement-check.ts and outer-retirement-precondition-check.ts,
// with `maskComments` carried by both — and the two files are NOT a whole-file fork (378 vs 384
// lines, near-disjoint exports), so this helper pair was the true residual overlap.
//
// A 硬规则 5b sweep of the same carrier (`plugin/scripts/*.ts`) found the maskComments body in a
// THIRD file: registry-bare-filename-scan.ts, whose own header had already said 「与
// outer-retirement-precondition-check.ts 的 maskComments 同语义」. A differential control over 23
// inputs (line/block/`#` comments, strings, template literals, escaped quotes, unterminated
// literals, empty) confirmed all three agree byte-for-byte, and that `codeOnlyText` in both its
// holders is exactly "blank the masked positions". All three now reach this module.
//
// ⛔ WHAT IS DELIBERATELY *NOT* UNIFIED (same discipline as the strippers above; each was read and
// rejected as a family member, not overlooked):
//   • `stripComments` (this module) — naive, NOT quote-aware: a `//` inside a string literal is
//     treated as a real comment. Acceptable only as an import-specifier pre-filter.
//   • `stripShellComments` (this module) — shell only: `#`, quote-aware, NO block comments.
//   • `checker-lib.ts#buildNonCodeMask` — the SAME skeleton plus string/template AND REGEX literal
//     masking; a regex literal written as `/import { test } from "node:test"/` satisfies it
//     (REFUTE round-2). A caller that must judge regex positions needs it, ⛔ not `maskComments`.
//   • `goal-driver-task-boundary-check.ts#maskCommentsAndStrings` — this mask EXTENDED with a second
//     string mask, and with the bash `#` branch deliberately REMOVED (that checker scans only `.ts`,
//     where `#` is the private-field sigil — masking it would hide real code).
//   • `profiles-role-coverage-check.ts#maskComments` — returns a STRING, strips only `//` (whole-line
//     and whitespace-preceded), deliberately no `#` and no block-comment awareness. Not this family.
//   • `registry-bare-filename-scan.ts#stripCommentsIncludingHash` — a NAME, not a second
//     implementation: it is this module's `maskComments` used as a stripper. Pinned by
//     `plugin/test/source-text-lib.test.mjs` ("no second declaration of the family").
// Collapsing any of them would silently change WHICH positions a checker judges — the 硬规则 3b
// failure shape, where a checker reading the wrong surface returns the "pass" shape.

/** Mark every COMMENT position: `mask[i] === 1` ⇔ byte `i` of `src` is a comment CHARACTER of a `//`
 *  line comment, a slash-star block comment, or a bash `#` line comment. Length-preserving and
 *  indexed exactly like `src`, so callers can report the line/column of a hit against the ORIGINAL
 *  text.
 *
 *  ⛔ LINE TERMINATORS ARE NEVER MASKED — not even inside a block comment. The mask marks the
 *  characters a comment OWNS, and a `\n` is a position, not comment text: masking it would make
 *  `codeOnlyText(src).split("\n").length` differ from `src.split("\n").length`, so a caller
 *  reporting a hit's line number would report a SMALLER line (one per block-comment line) while the
 *  character offsets stayed exact — a reading that is length-preserving and line-renumbering at once
 *  (硬规则 4: a structurally impossible promise reads as a measurement). Measured on the revision
 *  the filing cites — `plugin/scripts/oom-classify.ts`, 15580 bytes, 331 newlines: the old text kept
 *  15580 bytes but only 318 newlines (13 blanked), and the file's real `:283` call was reported as
 *  `:270` — exactly the 13-line shift. The `//` and `#` branches always stopped AT the newline; the
 *  block branch was the odd one out. (gap-adoption-checker-named-spec-unevaluatable)
 *
 *  ⛔ String / template literals are SKIPPED, never masked: an import specifier
 *  (`from "./x.ts"`) or a quoted filename (`file: "x.sh"`) is a REAL call surface and must land in
 *  an unmasked position. Skipping them is also what keeps a `//` or `#` INSIDE a literal from being
 *  read as a comment start (硬规则 2 — judge by position, but only the position the language says is
 *  a comment).
 *
 *  The bash `#` branch is UNCONDITIONAL (not whitespace-gated) because the callers' corpus includes
 *  `.ts`-named files that are really bash (e.g. runner-static-gate.ts, `source`d by scripts/test.sh)
 *  — a whitespace gate would miss a column-0 `#`. The price is that `this.#private` would be masked;
 *  no caller scans a file where that matters (kernel-sibling-resolution-check.ts, which does, carries
 *  its OWN whitespace-gated mask — deliberately NOT this one). */
export function maskComments(src: string): Uint8Array {
  const mask = new Uint8Array(src.length);
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      mask[i] = 1;
      mask[i + 1] = 1;
      i += 2;
      while (i < n && src[i] !== "\n") {
        mask[i] = 1;
        i++;
      }
      continue;
    }
    if (c === "/" && d === "*") {
      mask[i] = 1;
      mask[i + 1] = 1;
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        // A line terminator is a POSITION, not comment text — masking it renumbers every later line
        // (same rule the `//` / `#` branches above already follow by stopping AT the newline).
        if (src[i] !== "\n") mask[i] = 1;
        i++;
      }
      if (i < n) {
        mask[i] = 1;
        mask[i + 1] = 1;
        i += 2;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      i++;
      while (i < n) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (c === "#") {
      mask[i] = 1;
      i++;
      while (i < n && src[i] !== "\n") {
        mask[i] = 1;
        i++;
      }
      continue;
    }
    i++;
  }
  return mask;
}

/** `src` with every MASKED (comment) position replaced by a single space — same length as `src`, so
 *  offsets computed on the result stay valid against the original (line/column reporting) and a
 *  plain `includes` / `RegExp.test` on the result is a code-position judgment (硬规则 2).
 *
 *  Exactly "blank the mask" — `codeOnlyText(s)` ≡ the mask applied to `s` position by position.
 *  ⛔ The space (not deletion) is load-bearing: deleting would shift every later offset.
 *  ⛔ LINE NUMBERS ARE PRESERVED TOO (`split("\n").length` is identical to `src`'s), because
 *  `maskComments` never masks a line terminator — so this text is BOTH offset- and line-preserving
 *  and a caller may read a hit's line from either surface. A caller that does its own pass over
 *  `src` can equally use `lineOf(src, idx)`; the two agree by construction (pinned by
 *  `plugin/test/source-text-lib.test.mjs`). */
export function codeOnlyText(src: string): string {
  const mask = maskComments(src);
  const chars: string[] = [];
  for (let i = 0; i < src.length; i++) {
    chars.push(mask[i] === 1 ? " " : src[i]);
  }
  return chars.join("");
}

/**
 * Byte offset of the LAST `__FANIN_SUITE_START__` MARKER LINE (anchored at line start), or -1.
 *
 *  The suite log is rotated per fan-in round and each round starts with this marker line; readers
 *  slice from the last one so only the CURRENT round is parsed (gap-fan-in-suite-log-cross-relaunch-
 *  reuse). This rule used to live in three places with TWO spellings —
 *    /^__FANIN_SUITE_START__[^\n]*$/gm   (measure-trend-check.ts, fan-in-execute.js FIX_SCOPE_GATE)
 *    /^__FANIN_SUITE_START__\s/gm        (pre-verified-round-record.ts)
 *  — and they agreed only because the emitter always appends ` iso=...`. On a BARE marker line at
 *  EOF the first returns 0 and the second -1 (measured, node): a future emitter change that drops the
 *  trailing fields/newline would silently make one reader slice the whole file and another slice
 *  nothing, faking a checker-misreport. Finding `dup-last-suite-start-offset-divergent-regex`
 *  (routine `architecture-analysis`, runId `architecture-analysis-1792940968187`).
 *
 *  Why line-anchored, NOT `lastIndexOf(marker)`: a test-output line that merely MENTIONS the marker
 *  MID-LINE (e.g. this suite's own test description "…slices by the last __FANIN_SUITE_START__
 *  marker…") would slice from inside the run and DROP the real `__PERFILE__` lines before it (the
 *  fake checker-misreport closed by gap-measure-trend-check-slice-line-anchor /
 *  gap-wiring-B-verification-round-write-path / gap-fan-in-fix-scope-gate-slice-line-anchor).
 *
 *  Why `(?:\s|$)` and not `[^\n]*$`: the marker is a TOKEN, so `__FANIN_SUITE_START__EXTRA` is not a
 *  marker (\s enforces the boundary the `\s` spelling had); and `$` under the `m` flag admits a bare
 *  marker at EOF — the exact input where the two old spellings diverged. So the shared rule keeps
 *  BOTH old guarantees instead of silently choosing one.
 */
export function lastSuiteStartOffset(text: string): number {
  const re = /^__FANIN_SUITE_START__(?:\s|$)/gm;
  let last = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) last = m.index;
  return last;
}

// ── 命中行 + 紧邻注释块（第五轮同族抽库）────────────────────────────────────────────────────────
//
// PROVENANCE: finding `declaration-block-lines-dup` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1796952100026`, kind `byte-identical-body`, verdict `real-duplication`)
// reported the walk in TWO carriers with no shared edge —
//   concurrency-literal-check.ts        `export function declarationBlockLines` (marker: concurrency-default-fallback)
//   kernel-sibling-resolution-check.ts  `function declarationBlockLines`, PRIVATE  (marker: kernel-sibling-dev-tree-only)
// — differing only in brace layout and comments; the `// *` `#` continuation predicate and the
// "skip blanks, stop at the first CODE line" rule were identical.
//
// A 硬规则 5b sweep of the same carrier (`plugin/scripts/*.ts`, predicate
// `const block: string[] = [srcLines[<idx>]`) found the SAME walk inlined a THIRD time, inside
// suite-slot-ssot-check.ts#carriesExceptionMarker (marker: suite-slot-ssot-exception) — the routine
// named two of the three. All three now reach this one function.
//
// ⛔ WHAT IS DELIBERATELY *NOT* UNIFIED (same discipline as the strippers above; each was read and
// rejected as a family member, not overlooked): the MARKER PREDICATES stay per-carrier —
// `carriesFallbackMarker` / `isDefinitionPoint` (concurrency-literal-check.ts) and
// `carriesExceptionMarker` (suite-slot-ssot-check.ts). They agree on "walk up to the block" but
// differ in the token they search for AND in what they do with other lines (isDefinitionPoint also
// tests the block for a `process.env.QUAY_MAX_*` READ), so folding them would fuse three checks with
// three different exemptions into one — the 硬规则 3b shape where a checker that reads the wrong
// token returns the "pass" shape.
//
// ⛔ `srcLines[hitLineIdx] ?? ""` (the suite-slot/kernel spelling), NOT the bare index (the
// concurrency spelling): they are identical for every in-range hit, and the bare index would hand
// `undefined` to a `.includes`/`.test` call on an out-of-range one. Keeping the defensive form is
// the only choice that does not ADD a crash to two of the three carriers. The walk-up applies the
// same `?? ""` so the function is TOTAL over any index — no caller produces an out-of-range one, but
// a helper that throws on one is a latent crash, not a measurement.

/** 取命中行及其紧邻的注释块（命中行 + 向上连续注释行；跳过空行，遇第一条代码行终止）。
 *
 *  用于「豁免标记是否贴在【这一处】声明上」的判定：标记若贴在几行之外的**另一处**声明上，
 *  不得授权本命中。`srcLines` 是 `src.split("\n")`，`hitLineIdx` 是 0-based 行下标。 */
export function declarationBlockLines(srcLines: string[], hitLineIdx: number): string[] {
  const block: string[] = [srcLines[hitLineIdx] ?? ""];
  for (let i = hitLineIdx - 1; i >= 0; i--) {
    const t = (srcLines[i] ?? "").trim();
    if (t === "") continue; // blank — keep looking up (a blank separates block comments)
    if (/^(\/\/|\*|#)/.test(t)) { block.push(srcLines[i]); continue; }
    break; // a code line — the attached comment block ended
  }
  return block;
}
