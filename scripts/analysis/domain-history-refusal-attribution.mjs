// scripts/analysis/domain-history-refusal-attribution.mjs — WHO is wrong when the domain-history
// validator refuses a model reply: the MODEL, or the VALIDATOR?
//
// ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────
// A real-model evaluation records two very different outcomes under the same word "refused":
//
//   · the model asserted something the frozen material does not carry  ⇒ the model is wrong and
//     the refusal is the product doing its job (硬规则 3b: a judgement must not become a reading);
//   · the model asserted something the frozen material DOES carry, and the validator still
//     refused ⇒ the VALIDATOR is wrong, and the refusal is a named product defect.
//
// Collapsing the two is the failure this module exists to prevent: the first round of this
// evaluation recorded 「each refusal is correct」 as prose, and one of the three was NOT — the
// model named a dependency edge the frozen corpus really carries, and the codec refused it
// because it only splits the basis value on the ASCII `->` while the reply used `→`.
//
// So the attribution is DERIVED, not asserted: the refusal reason the shipping validator itself
// wrote is parsed into the assertion it refused, that assertion is re-checked against the FROZEN
// snapshot rows, and the verdict follows mechanically:
//
//     claim holds in the frozen material  ⇒ validator-defect
//     claim does not hold                 ⇒ model-error
//     neither can be read                 ⇒ evaluated:false (⛔ never a pass — 硬规则 3b)
//
// The checker (`domain-history-real-evaluation.mjs`) requires the evidence to RECORD this
// attribution and fails when the record and the re-derivation disagree; the node:test witness
// (`plugin/test/domain-history-evaluation-checker.test.mjs`) exercises every branch here against
// synthetic frozen rows, so the detector is load-bearing without any live model call.
//
// ⛔ This module reads only: the refusal reason string, and frozen snapshot rows. No model, no
//    run, no write, no mutation of the evidence.

export const ATTRIBUTION_VERDICTS = Object.freeze(["model-error", "validator-defect"]);
export const ATTRIBUTION_ASSERTION_KINDS = Object.freeze(["label-claim", "section-ref", "dependency-edge"]);

/** The separators a `dependency-edge` basis value may use. The SHIPPING codec parses the first
 *  one only (`task-codec.ts` — `basisValue.value.split("->")`); the second is what the model
 *  actually writes, because neither the prompt template nor the corpus spells out an ASCII form. */
export const EDGE_SEPARATORS = Object.freeze(["->", "\u2192"]);

const UNREADABLE = (code, reason) => ({ evaluated: false, code, reason });

/** Pull the quoted string that follows `label` in `text` — the validator quotes every value it
 *  refuses, so the reason text is the only place the refused assertion survives. */
function quotedAfter(text, marker) {
  const at = text.indexOf(marker);
  if (at === -1) return null;
  const rest = text.slice(at + marker.length);
  const quoted = rest.match(/^"((?:[^"\\]|\\.)*)"/);
  if (!quoted) return null;
  try {
    return JSON.parse(`"${quoted[1]}"`);
  } catch {
    return quoted[1];
  }
}

/**
 * Read the refusal reason the shipping validator wrote and return the ASSERTION it refused.
 *
 * The three shapes below are the codec's own message templates (`task-codec.ts`); a reason this
 * module cannot read is reported as `evaluated:false`, ⛔ never as "the refusal was fine".
 */
export function assertionOfRefusal(reason) {
  const text = String(reason ?? "");
  if (text.trim() === "") return UNREADABLE("REFUSAL-REASON-ABSENT", "the run carries no refusal reason to read");
  // answer-unlabelled-member: member "X" claims label "Y" but the frozen row carries [...]
  if (/claims label /.test(text)) {
    const taskId = quotedAfter(text, "member ");
    const label = quotedAfter(text, "claims label ");
    if (taskId === null || label === null) return UNREADABLE("REFUSAL-REASON-UNREADABLE", `the label-claim refusal names no member/label: ${JSON.stringify(text.slice(0, 160))}`);
    return { evaluated: true, assertion: { kind: "label-claim", taskId, label } };
  }
  // answer-missing-ref: task "X" carries no frozen section heading "Y" — a citation must name ...
  if (/carries no frozen section heading /.test(text)) {
    const taskId = quotedAfter(text, "task ");
    const section = quotedAfter(text, "carries no frozen section heading ");
    if (taskId === null || section === null) return UNREADABLE("REFUSAL-REASON-UNREADABLE", `the section-ref refusal names no task/section: ${JSON.stringify(text.slice(0, 160))}`);
    return { evaluated: true, assertion: { kind: "section-ref", taskId, section } };
  }
  // answer-theme-basis-mismatch: the frozen corpus carries no dependency edge "A → B" — ...
  if (/carries no dependency edge /.test(text)) {
    const value = quotedAfter(text, "carries no dependency edge ");
    if (value === null) return UNREADABLE("REFUSAL-REASON-UNREADABLE", `the dependency-edge refusal names no edge value: ${JSON.stringify(text.slice(0, 160))}`);
    const separator = EDGE_SEPARATORS.find((candidate) => value.includes(candidate)) ?? null;
    if (separator === null) {
      return UNREADABLE(
        "EDGE-VALUE-UNPARSEABLE",
        `the refused edge value ${JSON.stringify(value)} carries none of the separators this module can read (${EDGE_SEPARATORS.map((s) => JSON.stringify(s)).join(", ")}) — ⛔ the refusal's own truth cannot be derived from it`,
      );
    }
    const [from, to] = value.split(separator).map((part) => part.trim());
    if (!from || !to) return UNREADABLE("EDGE-VALUE-UNPARSEABLE", `the refused edge value ${JSON.stringify(value)} does not name two endpoints`);
    return { evaluated: true, assertion: { kind: "dependency-edge", from, to, separator, value } };
  }
  return UNREADABLE("REFUSAL-REASON-UNREADABLE", `this module does not know the refusal shape ${JSON.stringify(text.slice(0, 160))} — ⛔ an unknown refusal is not a verified one`);
}

/** Does the frozen row carry the heading `## <section>`? The frozen body is the whole body text. */
function frozenHasSection(body, section) {
  const escaped = section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^##[ \\t]+${escaped}[ \\t]*$`, "m").test(String(body ?? ""));
}

const rowOf = (frozenRows, taskId) => (frozenRows ?? []).find((row) => row?.taskId === taskId) ?? null;
const valueList = (cell) => (Array.isArray(cell?.value) ? cell.value : null);

/**
 * Re-derive the attribution from the frozen rows.
 *
 * @param {{ reason: string, frozenRows: Array<object> }} input
 * @returns {{
 *   evaluated: boolean, code?: string, reason?: string,
 *   assertion?: object, claimHolds?: boolean,
 *   verdict?: "model-error" | "validator-defect",
 *   cause?: string | null,
 * }}
 */
export function deriveRefusalAttribution({ reason, frozenRows }) {
  const read = assertionOfRefusal(reason);
  if (!read.evaluated) return read;
  const { assertion } = read;

  if (assertion.kind === "label-claim") {
    const row = rowOf(frozenRows, assertion.taskId);
    if (row === null) return UNREADABLE("FROZEN-ROW-ABSENT", `the frozen corpus carries no row ${JSON.stringify(assertion.taskId)}, so the label claim cannot be re-derived`);
    const labels = valueList(row.labels);
    if (labels === null) return UNREADABLE("FROZEN-LABELS-UNREADABLE", `the frozen row ${JSON.stringify(assertion.taskId)} carries no readable labels cell`);
    const claimHolds = labels.includes(assertion.label);
    return {
      evaluated: true,
      assertion,
      claimHolds,
      verdict: claimHolds ? "validator-defect" : "model-error",
      cause: claimHolds ? "the frozen row DOES carry the label the validator said it does not" : null,
    };
  }

  if (assertion.kind === "section-ref") {
    const row = rowOf(frozenRows, assertion.taskId);
    if (row === null) return UNREADABLE("FROZEN-ROW-ABSENT", `the frozen corpus carries no row ${JSON.stringify(assertion.taskId)}, so the section claim cannot be re-derived`);
    const body = row.body?.value ?? null;
    if (typeof body !== "string") return UNREADABLE("FROZEN-BODY-UNREADABLE", `the frozen row ${JSON.stringify(assertion.taskId)} carries no readable body`);
    const claimHolds = frozenHasSection(body, assertion.section);
    return {
      evaluated: true,
      assertion,
      claimHolds,
      verdict: claimHolds ? "validator-defect" : "model-error",
      cause: claimHolds ? `the frozen body DOES carry a ${JSON.stringify(`## ${assertion.section}`)} heading` : null,
    };
  }

  // dependency-edge
  const row = rowOf(frozenRows, assertion.from);
  if (row === null) return UNREADABLE("FROZEN-ROW-ABSENT", `the frozen corpus carries no row ${JSON.stringify(assertion.from)}, so the edge claim cannot be re-derived`);
  const edges = valueList(row.dependsOn);
  if (edges === null) return UNREADABLE("FROZEN-EDGES-UNREADABLE", `the frozen row ${JSON.stringify(assertion.from)} carries no readable dependsOn cell`);
  const claimHolds = edges.includes(assertion.to);
  const codecParsesSeparator = assertion.value.includes("->");
  return {
    evaluated: true,
    assertion,
    claimHolds,
    verdict: claimHolds ? "validator-defect" : "model-error",
    // The cause is derived, not asserted: when the claim HOLDS but the refused value uses a
    // separator the shipping codec does not split on, the refusal did not come from the corpus.
    cause: claimHolds && !codecParsesSeparator
      ? `the frozen row ${JSON.stringify(assertion.from)} DOES carry the edge, and the refused value separates its endpoints with ${JSON.stringify(assertion.separator)} — a separator the shipping codec does not parse, so the refusal is a PARSE failure reported as a corpus fact`
      : claimHolds
        ? "the frozen row DOES carry the edge the validator said it does not"
        : null,
  };
}

/** Compare what the evidence RECORDED against what the frozen material re-derives. */
export function attributionProblems(recorded, derived) {
  const problems = [];
  if (!derived.evaluated) return [derived.reason ?? derived.code ?? "the attribution could not be derived"];
  const record = recorded ?? null;
  if (record === null || typeof record !== "object") return ["the evidence records no refusal attribution"];
  if (!ATTRIBUTION_VERDICTS.includes(record.verdict)) problems.push(`attribution.verdict reads ${JSON.stringify(record.verdict)}, not one of ${ATTRIBUTION_VERDICTS.join("|")}`);
  if (record.verdict !== derived.verdict) problems.push(`the evidence records verdict ${JSON.stringify(record.verdict)} but the frozen material derives ${JSON.stringify(derived.verdict)}`);
  if (typeof record.claimHolds !== "boolean") problems.push(`attribution.claimHolds reads ${JSON.stringify(record.claimHolds)}, not a boolean`);
  else if (record.claimHolds !== derived.claimHolds) problems.push(`the evidence records claimHolds=${record.claimHolds} but the frozen material re-derives ${derived.claimHolds}`);
  const recordedAssertion = record.assertion ?? null;
  if (recordedAssertion === null || typeof recordedAssertion !== "object") problems.push("attribution.assertion is missing — a verdict with no named assertion cannot be checked");
  else if (JSON.stringify(recordedAssertion) !== JSON.stringify(derived.assertion)) {
    problems.push(`attribution.assertion ${JSON.stringify(recordedAssertion)} is not the assertion the validator refused ${JSON.stringify(derived.assertion)}`);
  }
  // A derived defect must CARRY its cause: recording `validator-defect` with no cause hides the
  // very thing that makes it a defect, and a cause that blames a different mechanism contradicts
  // the derivation (硬规则 3b — 「未评估」/「未记录」 must not read as 「没问题」).
  const recordedCause = typeof record.cause === "string" ? record.cause.trim() : "";
  if (derived.cause !== null && derived.cause !== undefined) {
    if (recordedCause === "") problems.push(`the derivation finds a defect cause but the evidence records none (derived: ${JSON.stringify(derived.cause)})`);
    else if (/parse|separator/i.test(recordedCause) !== /parse|separator/i.test(derived.cause)) {
      problems.push(`the evidence's cause ${JSON.stringify(record.cause)} disagrees with the derived cause ${JSON.stringify(derived.cause)}`);
    }
  } else if (/parse|separator/i.test(recordedCause)) {
    problems.push(`the evidence blames a parse/separator cause ${JSON.stringify(record.cause)} that the frozen material does not derive`);
  }
  return problems;
}
