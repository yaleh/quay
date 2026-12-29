// fixture-silence-budget.mjs — the ONE silence budget for fixture suites that exit almost
// immediately (`echo suite-running; exit 0`).
//
// ⛔ 500 ms was measuring PROCESS STARTUP LATENCY, not silence. The suite runner opens this window
// when it SPAWNS the suite, so the budget also has to cover scheduling, `bash` start-up, the first
// line being written, and that line being read back. On a loaded box that takes longer than half a
// second, and the watchdog then reports a suite that never finished starting as
// `reason=suite hung` — measured 2026-12-29, run 52463258189:
//
//   ✖ AC3 — landed 后清理… (worker-driver-fan-in-s13)
//     AssertionError: must land (step=suite reason=suite hung: silence watchdog killed the suite
//     (no output ≥ silence timeout))
//
// That run was not starved: the container's pids peak was ~205 of 4096 with ZERO rejections
// (`pids.events: max 0`), memory 1–4 GiB of 64 GiB, `cpu.pressure` avg300 ≤ 0.22 %. The box was
// merely slow enough at spawn time to trip a half-second window — i.e. the fixture was measuring the
// host, not the runner.
//
// 5 s keeps every arm able to take false: a fixture that really hangs still trips it, and nothing
// waits 5 s when the fixture exits immediately. ⛔ The deliberate-hang arms are NOT this constant —
// they set their own small budget (`silenceMs: 400` around a `sleep 100`) because "a hang is
// detected" is the thing they measure.
//
// ⛔ One constant rather than fourteen hand-copied `500`s, which is the drift this repo forbids. The
// two `silenceMs: 500` sites in `driver-anchor-kind-silence.test.mjs` are a DIFFERENT quantity (the
// anchor's kind-silence threshold, asserted as `staleMs === silenceMs`) and must keep their own
// value.
export const FIXTURE_SUITE_SILENCE_MS = 5_000;
