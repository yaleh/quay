import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-parser.ts
import fs from "node:fs";
import path2 from "node:path";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import path from "node:path";
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// packages/quay/src/domain/touches-annotation.ts
function stripTrailingFullWidthAnnotation(s) {
  const t = s.trimEnd();
  const i = t.length - 1;
  if (t[i] !== "\uFF09") return s;
  let depth = 0;
  let open = -1;
  for (let j = i; j >= 0; j--) {
    const c = t[j];
    if (c === "\uFF09") depth++;
    else if (c === "\uFF08" && --depth === 0) {
      open = j;
      break;
    }
  }
  if (open === -1) return s;
  let k = open;
  while (k > 0 && /\s/.test(t[k - 1])) k--;
  return t.slice(0, k);
}
var TOUCH_PATH_TOKEN_RE = /^[^\s`'"()（）]+/;
var TOUCH_CONCRETE_PATH_RE = /\/|\.[A-Za-z0-9]{1,10}$/;
var TOUCH_ANNOTATION_HEAD_RE = /^[`'"（(]/;
function stripTouchAnnotation(entry) {
  const raw = String(entry);
  const t = raw.trim();
  const m = TOUCH_PATH_TOKEN_RE.exec(t);
  if (m && TOUCH_CONCRETE_PATH_RE.test(m[0])) {
    const tail = t.slice(m[0].length).replace(/^\s+/, "");
    if (tail && TOUCH_ANNOTATION_HEAD_RE.test(tail)) return m[0];
  }
  let s = raw.trimEnd();
  for (; ; ) {
    const before = s;
    s = stripTrailingFullWidthAnnotation(s);
    s = s.replace(/\s*\([^)]*\)\s*$/, "").trimEnd();
    if (s === before) break;
  }
  return s.trim();
}
var TOUCH_QUOTE_STRIP_RE = /^[`"']+|[`"']+$/g;
function stripTouchQuotes(entry) {
  return String(entry).replace(TOUCH_QUOTE_STRIP_RE, "").trim();
}
function normalizeTouchEntry(entry) {
  const stripped = stripTouchAnnotation(stripTouchQuotes(entry));
  const cleaned = stripTouchQuotes(stripped);
  return cleaned.replace(/^\.\//, "").trim();
}
function parseTouchBulletPaths(touchesSection) {
  if (!touchesSection) return [];
  return String(touchesSection).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[-*]\s+/.test(l)).map((l) => l.replace(/^[-*]\s+/, "").trim()).map(normalizeTouchEntry).filter(Boolean);
}
var TOUCHES_RULE_IDS = ["s3-7", "sa5b-3", "sa5b-4"];
var TOUCHES_PROBLEM_CODES = [
  {
    code: "touches-annotation-halfwidth-literal",
    atom: "annotation",
    rule: "s3-7",
    meaning: "a half-width (\u2026) that is LITERAL text (more path follows the closing paren, e.g. `foo(bar).ts`) is stripped as if it were a trailing annotation \u2014 the tail after the paren is lost"
  },
  {
    code: "touches-section-ambiguous",
    atom: "section",
    rule: "sa5b-3",
    meaning: "the body carries more than one heading matching ^touches \u2014 exactly ONE section is read, so the others are dead text that looks like a declaration"
  },
  {
    code: "touches-label-unrecognized",
    atom: "label",
    rule: "sa5b-4",
    meaning: "a label-family annotation ((add)/(create)/(removed)/\u2026) is not one of the recognized structural tags \u2014 it is treated as prose and the entry keeps NO exists-on-disk exemption"
  },
  {
    code: "touches-label-fullwidth",
    atom: "label",
    rule: "sa5b-4",
    meaning: "a recognized structural tag written in FULL-WIDTH parens \uFF08new\uFF09/\uFF08delete\uFF09 is not captured as a tag (only ASCII (\u2026) is) \u2014 the entry silently loses its (new)/(delete) exemption"
  }
];
var TOUCHES_READING_CODES = [
  {
    code: "touches-section-canonical",
    atom: "section",
    rule: "sa5b-3",
    meaning: "which selection path chose the section: 'exact' (a heading spelled exactly Touches), 'fallback' (highest level among ^touches headings), or 'absent'"
  },
  {
    code: "touches-label-new",
    atom: "label",
    rule: "sa5b-4",
    meaning: "how many declared entries carry the (new) structural tag (a file this task will CREATE)"
  },
  {
    code: "touches-label-delete",
    atom: "label",
    rule: "sa5b-4",
    meaning: "how many declared entries carry the (delete)/(deleted) structural tag (a file this task will DELETE)"
  }
];

// packages/quay/src/domain/task-self-touch.ts
var NON_DISPATCHABLE_LABELS = ["fixture", "ac"];
function tagFromAnnotation(text) {
  const a = String(text ?? "").trim().toLowerCase();
  if (a === "new") return "new";
  if (a === "delete" || a === "deleted") return "delete";
  return null;
}
function touchTagOf(entry) {
  const e = stripTouchQuotes(String(entry ?? ""));
  const tag = tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*$/)?.[1]);
  if (tag) return tag;
  return tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*[（]/)?.[1]);
}
function parseTouchEntriesWithTags(touchesSection) {
  if (!touchesSection) return [];
  const out = [];
  for (const raw of String(touchesSection).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^[-*]\s+(.+)$/);
    if (!m) continue;
    let entry = m[1].trim();
    entry = stripTouchQuotes(entry);
    const tag = touchTagOf(entry);
    const path3 = normalizeTouchEntry(entry);
    if (!path3) continue;
    out.push({ path: path3, tag });
  }
  return out;
}
function extractTouchesSection(fullText) {
  const lines = String(fullText).split(/\r?\n/);
  const candidates = [];
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].trimEnd().match(/^(#{1,6})\s+(.*)$/);
    if (!heading) continue;
    const text = heading[2].trim();
    if (/^touches\b/i.test(text)) candidates.push({ line: i, level: heading[1].length, text });
  }
  if (candidates.length === 0) {
    return { hasSection: false, section: "", heading: null, startLine: null, level: null };
  }
  const exact = candidates.filter((c) => c.text.toLowerCase() === "touches");
  const chosen = exact.length ? exact[0] : candidates.slice().sort((a, b) => a.level - b.level || a.line - b.line)[0];
  const out = [];
  for (let i = chosen.line + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (/^#{1,6}\s+/.test(line)) break;
    out.push(line);
  }
  return {
    hasSection: true,
    section: out.join("\n"),
    heading: chosen.text,
    startLine: chosen.line + 1,
    level: chosen.level
  };
}
function frontmatterRole(taskBody) {
  const m = String(taskBody || "").match(/^role:\s*["']?([^\s"']+)/m);
  return m ? m[1] : null;
}
function selfTouchEntry(taskBody, taskId) {
  const { hasSection, section } = extractTouchesSection(taskBody);
  if (!hasSection) return null;
  const expected = `tasks/${taskId}.md`;
  return parseTouchEntriesWithTags(section).find((e) => e.path === expected) ?? null;
}
function selfTouchCheck(taskBody, taskId, role) {
  const expected = `tasks/${taskId}.md`;
  const entry = selfTouchEntry(taskBody, taskId);
  const ok = entry !== null && entry.tag !== "new";
  const compound = (role ?? frontmatterRole(taskBody)) === "compound";
  return { ok, expected, entry, compound };
}
function isFixtureTask(raw) {
  const fm = String(raw).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return false;
  const flow = fm[1].match(/^labels:\s*\[([^\]]*)\]\s*$/m);
  if (flow) {
    return flow[1].split(",").some((v) => NON_DISPATCHABLE_LABELS.includes(v.trim().replace(/^["']|["']$/g, "")));
  }
  const lines = fm[1].split(/\r?\n/);
  const idx = lines.findIndex((l) => /^labels:\s*$/.test(l));
  if (idx < 0) return false;
  for (let i = idx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+-\s+(.+?)\s*$/);
    if (m) {
      if (NON_DISPATCHABLE_LABELS.includes(m[1].replace(/^["']|["']$/g, ""))) return true;
    } else if (/^\S/.test(lines[i])) break;
  }
  return false;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-parser.ts
var UNCERTAIN_TOUCH_ANNOTATION_RE = /若成|若作|若|或等价|或|可能|也许|待定|暂定|拟|说不定|未定/;
function isBareDirectoryTouch(p, root) {
  const s = String(p ?? "").replace(/^\.\//, "").trim();
  if (!s) return true;
  if (s.endsWith("/")) return true;
  if (/[*?]/.test(s)) return false;
  if (root) {
    try {
      const st = fs.statSync(path2.join(root, s));
      if (st.isDirectory()) return true;
      if (st.isFile()) return false;
    } catch {
    }
  }
  return !s.split("/").pop().includes(".");
}
function flagBareDirUncertainTouches(touchesSection, root) {
  if (!touchesSection) return [];
  const out = [];
  for (const raw of String(touchesSection).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^[-*]\s+(.+)$/);
    if (!m) continue;
    const entry = m[1].trim();
    const annM = entry.match(/(?:（([^）]*)）|\(([^)]*)\))\s*$/);
    if (!annM) continue;
    const annotation = (annM[1] ?? annM[2] ?? "").trim();
    if (!annotation || !UNCERTAIN_TOUCH_ANNOTATION_RE.test(annotation)) continue;
    const p = stripTouchAnnotation(entry);
    if (isBareDirectoryTouch(p, root)) out.push({ raw: entry, path: p, annotation });
  }
  return out;
}
function touchesBulletEntries(sectionText) {
  const out = [];
  for (const raw of String(sectionText ?? "").split(/\r?\n/)) {
    const m = raw.trim().match(/^[-*]\s+(.+)$/);
    if (m) out.push(stripTouchQuotes(m[1].trim()));
  }
  return out;
}
function touchesHeadingCandidates(fullText) {
  const out = [];
  for (const line of String(fullText ?? "").split(/\r?\n/)) {
    const h = line.trimEnd().match(/^(#{1,6})\s+(.*)$/);
    if (h && /^touches\b/i.test(h[2].trim())) out.push({ level: h[1].length, text: h[2].trim() });
  }
  return out;
}
function sectionWithoutSa5b3(fullText) {
  const lines = String(fullText ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].trimEnd().match(/^(#{1,6})\s+(.*)$/);
    if (!h || !/^touches\b/i.test(h[2].trim())) continue;
    const body = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (/^#{1,6}\s+/.test(lines[j].trimEnd())) break;
      body.push(lines[j].trimEnd());
    }
    return { hasSection: true, section: body.join("\n"), heading: h[2].trim(), startLine: i + 1, level: h[1].length, selection: "latch" };
  }
  return { hasSection: false, section: "", heading: null, startLine: null, level: null, selection: "absent" };
}
var TOUCHES_LABEL_FAMILY = /* @__PURE__ */ new Set([
  "new",
  "create",
  "created",
  "add",
  "added",
  "add new",
  "delete",
  "deleted",
  "del",
  "remove",
  "removed",
  "drop",
  "\u65B0\u589E",
  "\u65B0\u5EFA",
  "\u5220\u9664",
  "\u79FB\u9664"
]);
var TOUCHES_RECOGNIZED_TAGS = /* @__PURE__ */ new Set(["new", "delete", "deleted"]);
function touchesCodeRow(code) {
  for (const row of TOUCHES_PROBLEM_CODES) if (row.code === code) return { ...row, kind: "problem" };
  for (const row of TOUCHES_READING_CODES) if (row.code === code) return { ...row, kind: "reading" };
  throw new Error(`diagnoseTouches: unknown code ${code} (not in TOUCHES_PROBLEM_CODES / TOUCHES_READING_CODES)`);
}
function diagnoseTouches(text, options = {}) {
  const enabled = Array.from(options.rules ?? TOUCHES_RULE_IDS);
  const has = (rule) => enabled.includes(rule);
  let section;
  if (has("sa5b-3")) {
    const sel = extractTouchesSection(text);
    const selection = !sel.hasSection ? "absent" : sel.heading.toLowerCase() === "touches" ? "exact" : "fallback";
    section = { ...sel, selection };
  } else {
    section = sectionWithoutSa5b3(text);
  }
  const sectionText = section.section;
  let tags;
  if (has("s3-7") && has("sa5b-4")) {
    tags = parseTouchEntriesWithTags(sectionText);
  } else if (has("s3-7")) {
    tags = parseTouchEntriesWithTags(sectionText).map(({ path: path3 }) => ({ path: path3, tag: null }));
  } else {
    tags = touchesBulletEntries(sectionText).map((entry) => ({
      path: entry.replace(/^\.\//, "").trim(),
      tag: has("sa5b-4") ? touchTagOf(entry) : null
    })).filter((e) => e.path);
  }
  const problems = [];
  const push = (code, detail) => problems.push({ ...touchesCodeRow(code), detail });
  if (has("s3-7")) {
    for (const entry of touchesBulletEntries(sectionText)) {
      const m = /\([^)]*\)(\S)/.exec(entry);
      if (m) push("touches-annotation-halfwidth-literal", `half-width paren is literal in entry: ${entry}`);
    }
  }
  if (has("sa5b-4")) {
    for (const entry of touchesBulletEntries(sectionText)) {
      const fullWidth = entry.match(/（([^（）]*)）\s*$/);
      if (fullWidth) {
        const inner2 = fullWidth[1].trim().toLowerCase();
        if (TOUCHES_RECOGNIZED_TAGS.has(inner2)) {
          push("touches-label-fullwidth", `structural tag spelled in full-width parens (tag not captured): ${entry}`);
          continue;
        }
      }
      const trailing = entry.match(/\s*\(([^)]*)\)\s*$/);
      const inner = trailing?.[1]?.trim().toLowerCase();
      if (inner && TOUCHES_LABEL_FAMILY.has(inner) && !TOUCHES_RECOGNIZED_TAGS.has(inner)) {
        push("touches-label-unrecognized", `annotation "${inner}" is label-family but not a recognized tag (new|delete|deleted): ${entry}`);
      }
    }
  }
  if (has("sa5b-3")) {
    const candidates = touchesHeadingCandidates(text);
    if (candidates.length > 1) {
      push(
        "touches-section-ambiguous",
        `${candidates.length} headings match ^touches (${candidates.map((c) => `"${c.text}"`).join(", ")}) \u2014 only "${section.heading}" is read`
      );
    }
  }
  const order = new Map(TOUCHES_PROBLEM_CODES.map((r, i) => [r.code, i]));
  problems.sort((a, b) => order.get(a.code) - order.get(b.code));
  const readings = [];
  const notEvaluated = [];
  for (const row of TOUCHES_PROBLEM_CODES.concat(TOUCHES_READING_CODES)) {
    if (!has(row.rule)) {
      notEvaluated.push({ code: row.code, atom: row.atom, rule: row.rule, reason: `rule ${row.rule} is not in the enabled rule registry (${enabled.join(", ") || "<empty>"})` });
    }
  }
  if (has("sa5b-3")) {
    const row = touchesCodeRow("touches-section-canonical");
    readings.push({ code: row.code, atom: row.atom, rule: row.rule, meaning: row.meaning, value: section.selection });
  }
  if (has("sa5b-4")) {
    const newCount = tags.filter((t) => t.tag === "new").length;
    const deleteCount = tags.filter((t) => t.tag === "delete").length;
    for (const [code, value] of [["touches-label-new", newCount], ["touches-label-delete", deleteCount]]) {
      const row = touchesCodeRow(code);
      readings.push({ code: row.code, atom: row.atom, rule: row.rule, meaning: row.meaning, value });
    }
  }
  return { problems, readings, notEvaluated, section, tags, rules: enabled };
}
if (isDirectEntry(import.meta, void 0, "touches-parser")) {
  process.stdout.write("Usage: touches-parser.ts is a shared module, not a CLI \u2014 import { parseTouchEntries, extractTouchesSection, stripTouchAnnotation, diagnoseTouches } from it.\n");
}
export {
  NON_DISPATCHABLE_LABELS,
  TOUCHES_PROBLEM_CODES,
  TOUCHES_READING_CODES,
  TOUCHES_RULE_IDS,
  UNCERTAIN_TOUCH_ANNOTATION_RE,
  diagnoseTouches,
  extractTouchesSection,
  flagBareDirUncertainTouches,
  isBareDirectoryTouch,
  isFixtureTask,
  parseTouchBulletPaths as parseTouchEntries,
  parseTouchEntriesWithTags,
  selfTouchCheck,
  selfTouchEntry,
  stripTouchAnnotation,
  touchTagOf
};
