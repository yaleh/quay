# Task granularity (moved out of SKILL.md)

## Granularity

Optimize task size for throughput — worker time per unit of landed work. Per-task latency is not
a reason to split: a few minutes per task is negligible. The store imposes no upper bound on task
size, and nothing in this workflow asks for small tasks.

Why: every landed task pays a cost that barely depends on its size. **The numbers below are a
dated reading, not a rule — 来源与复跑见 `docs/analysis/task-granularity-and-throughput-2026-10-07.md`**
(that document holds the 口径/definitions, the full 10-bin table with intervals, and the exact
`--report` command that regenerates every figure here). Fitted on tasks first
dispatched on or after 2026-09-16 (≈950 measurable landed tasks, six projects; size = changed
lines of code + tests in the landing diff). ⚠️ The counts and the low-order digits move every
time a task lands — read them as magnitudes, and re-run before quoting a figure:

- the landing round costs ~18 min + a small per-100-line term (the slope's interval in the
  analysis doc is wide — do not quote a point value for it);
- each task also needs ~0.94 failed rounds on average (suite red, ff race, …), each ~22 min.
  That count is **U-shaped, not flat**: it is highest for the smallest tasks (fixed cost of a
  new task) and rises again above ~1500 lines. It is not a reason to split — see below.

So the same work costs far less worker time in larger tasks. Measured worker-hours per 1000
changed lines, by task size (full table with 95% intervals in the analysis doc):

    <100: ≈13   250–400: ≈1.6   600–1000: ≈0.8   1000–1500: ≈0.55
    1500–2000: ≈0.50   2000–3000: ≈0.4   3000+: ≈0.16

Rules that follow:
- Make a task as large as one coherent mechanism or deliverable. Below ~300 changed lines,
  prefer merging into a related task (step 2b) over filing separately.
- No size-based upper limit. The gain flattens past ~1500 lines; even the 3000+ bin is the
  cheapest per 1000 lines, so neither split nor merge on size alone there.
- Larger tasks fail their FIRST landing attempt more often and (unlike the earlier reading) their
  total failed rounds do rise above ~1500 lines — but the cost *per 1000 changed lines* keeps
  falling, so this costs latency and a little worker time, not throughput. Not a split reason.

Split only for reasons other than size: an AC that can only be satisfied after another part
lands, or parts that are genuinely separate deliverables (different mechanisms, independent
acceptance). Splitting so that parts run in parallel adds total worker time and is not a
throughput gain.

Caveats: observational, not causal; changed lines are a size proxy, not value; tasks that never
landed (or landed without a `Merge branch 'develop' into task/<id>` commit) are not in the
sample. Every figure above is regenerable — run the `--report` command printed at the top of
`docs/analysis/task-granularity-and-throughput-2026-10-07.md` and update this block from it.

Do not use the number of Touches entries, the number of ACs, or the AC type as a split trigger —
none of them predicted rework once project and era were controlled for. The Touches entries
this skill requires (self-touch, tests, registrations) are not a sign that the task is too big.
