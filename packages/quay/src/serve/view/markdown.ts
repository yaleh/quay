// markdown.ts — the serve layer's HTML-escaping / markdown rendering primitives.
// Extracted verbatim from serve-render.ts by
// gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131: that
// god-file mixed four responsibilities its own symbol list separated cleanly, and the markdown
// renderer (renderMarkdown / inlineMarkdown / linkifyEntities) plus the HTML primitives it builds
// on are one of them — they depend on nothing in the page-chrome module.
//
// LEAF DIRECTION (don't break this): this module imports NOTHING from ./serve-render.ts. The
// re-export runs the other way (serve-render.ts → here), for the same reason ./serve-lang.ts and
// ./serve-i18n.ts sit below it; the reverse edge would be a value cycle.

// ── Rendering helpers (moved from serve.ts) ──────────────────────────────────

export function html(strings: TemplateStringsArray, ...values: unknown[]): string {
  return strings.reduce((acc: string, s: string, i: number) => acc + s + (values[i] ?? ""), "");
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c] as string));
}

// QW-002: minimal inline markdown-to-HTML renderer. Handles the constructs
// found in quay task bodies: fenced code blocks, ATX headings (#/##/###),
// bold (**...**), inline code (`...`), unordered lists (- item), ordered
// lists (1. item), horizontal rules (---/***), and paragraph breaks.
// Uses a line-by-line state machine; no external dependency.
// gap-webui-goal-detail-no-entity-links: two backward-compatible opt-ins on renderMarkdown
// (default opts reproduce the exact pre-task output, so the task page and /live are untouched):
//   - `headingOffset` (default 1): the ATX '#' count's offset. The task detail page keeps the
//     historical `# → h2, ## → h3` demotion ("h1 is the page title"); the three ENTITY detail
//     pages (/goal /adr /doc) pass 0 so a body `## Section` renders as `<h2>` and never skips
//     straight from the page `<h1>` to `<h3>` (AC5).
//   - `linkResolver` (default undefined): when set, bare entity ids (AC-?\d+ / GOAL-\d+ / DIR-\d+
//     / ADR-\d+) the resolver maps to an href are turned into `<a>` links; ids the resolver
//     rejects stay plain text (AC3 — never fabricate a dead link).
export interface RenderMarkdownOpts {
  linkResolver?: (id: string) => string | null;
  headingOffset?: number;
}

// Entity-id shape shared by the three entity detail pages' body back-links. `AC-?` admits both
// the prose form "AC156" (no dash) and the canonical "AC-156" — the resolver normalizes to the
// canonical id before its existence lookup.
const ENTITY_REF_RE = /\b(AC-?\d+|GOAL-\d+|DIR-\d+|ADR-\d+)\b/g;

// Pure linkifier: turn every entity-shaped token for which `hrefFor` returns a non-null href into
// an <a>; leave the rest as plain text (AC3 — a non-existent id must never become a dead link).
export function linkifyEntities(text: string, hrefFor: (id: string) => string | null): string {
  return text.replace(ENTITY_REF_RE, (match, id: string) => {
    const href = hrefFor(id);
    return href ? `<a href="${escapeHtml(href)}">${id}</a>` : match;
  });
}

export function renderMarkdown(text: string | undefined | null, opts: RenderMarkdownOpts = {}): string {
  const headingOffset = opts.headingOffset ?? 1;
  const linkResolver = opts.linkResolver;
  const lines = String(text ?? "").split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let fenceLang = "";
  let fenceBuf: string[] = [];
  let inList: "ul" | "ol" | null = null;
  let listBuf: string[] = [];
  let paraBuf: string[] = [];

  function flushList(): void {
    if (!inList) return;
    const tag = inList;
    out.push(`<${tag}>`);
    for (const item of listBuf) {
      // DIR-025/M41: GFM task-list checkbox glyphs (`[ ]` / `[x]`) at the start of a list
      // item — as found rendering literally (e.g. "[ ] some AC text") when the full DIR
      // Acceptance Criteria / Definition of Done checklists were first projected into
      // directive task bodies. Render as a real (disabled, state-only) checkbox input
      // instead of leaving the bracket glyph as plain text. Minimal, additive tweak only —
      // does not touch any other list/paragraph rendering path.
      const cbm = /^\[([ xX])\]\s+(.*)$/.exec(item);
      if (cbm) {
        const checked = cbm[1].toLowerCase() === "x";
        out.push(
          `<li class="task-list-item"><input type="checkbox" disabled${checked ? " checked" : ""}> ${inlineMarkdown(cbm[2], opts)}</li>`
        );
      } else {
        out.push(`<li>${inlineMarkdown(item, opts)}</li>`);
      }
    }
    out.push(`</${tag}>`);
    listBuf = [];
    inList = null;
  }

  function flushPara(): void {
    if (paraBuf.length === 0) return;
    const text2 = paraBuf.join(" ");
    if (text2.trim()) out.push(`<p>${inlineMarkdown(text2, opts)}</p>`);
    paraBuf = [];
  }

  for (const line of lines) {
    // Fenced code block toggle
    if (/^```/.test(line)) {
      if (!inFence) {
        flushList();
        flushPara();
        inFence = true;
        fenceLang = line.slice(3).trim();
        fenceBuf = [];
      } else {
        const langAttr = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : "";
        out.push(`<pre><code${langAttr}>${escapeHtml(fenceBuf.join("\n"))}</code></pre>`);
        inFence = false;
        fenceLang = "";
        fenceBuf = [];
      }
      continue;
    }
    if (inFence) { fenceBuf.push(line); continue; }

    // ATX headings
    const hm = /^(#{1,3})\s+(.*)$/.exec(line);
    if (hm) {
      flushList();
      flushPara();
      const lvl = hm[1].length + headingOffset; // default # → h2, ## → h3 (task page); detail pages pass 0 → ## → h2
      out.push(`<h${lvl}>${escapeHtml(hm[2].trim())}</h${lvl}>`);
      continue;
    }

    // Horizontal rule
    if (/^[-*]{3,}\s*$/.test(line.trim())) {
      flushList();
      flushPara();
      out.push("<hr>");
      continue;
    }

    // Unordered list item
    const ulm = /^[-*+]\s+(.*)$/.exec(line);
    if (ulm) {
      flushPara();
      if (inList !== "ul") { flushList(); inList = "ul"; }
      listBuf.push(ulm[1]);
      continue;
    }

    // Ordered list item
    const olm = /^\d+\.\s+(.*)$/.exec(line);
    if (olm) {
      flushPara();
      if (inList !== "ol") { flushList(); inList = "ol"; }
      listBuf.push(olm[1]);
      continue;
    }

    // Blank line — flush current list or paragraph
    if (/^\s*$/.test(line)) {
      flushList();
      flushPara();
      continue;
    }

    // Regular text — accumulate into paragraph (flush list first)
    if (inList) { flushList(); }
    paraBuf.push(line.trimEnd());
  }

  // End-of-input flush
  if (inFence) {
    const langAttr = fenceLang ? ` class="language-${escapeHtml(fenceLang)}"` : "";
    out.push(`<pre><code${langAttr}>${escapeHtml(fenceBuf.join("\n"))}</code></pre>`);
  }
  flushList();
  flushPara();

  return out.join("\n");
}

// Inline markdown: code spans, bold, italic — with correct HTML escaping.
// Process segments: alternate between code spans and the rest.
export function inlineMarkdown(text: string, opts: RenderMarkdownOpts = {}): string {
  // Process segments: alternate between code spans and the rest.
  const parts = text.split(/(`[^`]*`)/);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      // Code span — entity ids inside code are code, never links.
      const inner = part.slice(1, -1);
      return `<code>${escapeHtml(inner)}</code>`;
    }
    // Regular text: escape HTML, then apply bold/italic, then linkify entity ids.
    let s = escapeHtml(part);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    if (opts.linkResolver) s = linkifyEntities(s, opts.linkResolver);
    return s;
  }).join("");
}
