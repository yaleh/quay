import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/git-runner.ts
import { spawnSync } from "node:child_process";
function git(cwd, args, opts = {}) {
  const r = spawnSync("git", ["-C", cwd, "-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    ...opts.maxBuffer === void 0 ? {} : { maxBuffer: opts.maxBuffer },
    ...opts.timeout === void 0 ? {} : { timeout: opts.timeout }
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function nonEmptyLines(s) {
  return s.split("\n").map((x) => x.trim()).filter((x) => x.length > 0);
}
function revParseSha(root, revision) {
  const r = git(root, ["rev-parse", "--verify", "--quiet", revision]);
  if (r.status !== 0) return null;
  const sha = r.stdout.trim();
  return sha.length > 0 ? sha : null;
}
function headExists(root) {
  const r = git(root, ["rev-parse", "--verify", "HEAD"]);
  if (r.status === 0) return true;
  if (r.status === -1) return null;
  return false;
}
function showFile(root, ref, rel) {
  const r = git(root, ["show", `${ref}:${rel}`]);
  return r.status === 0 ? r.stdout : null;
}
function ancestry(root, ancestor, descendant) {
  const r = git(root, ["merge-base", "--is-ancestor", ancestor, descendant]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null;
}
function enumerateReleaseRefs(root, globs) {
  const r = git(root, [
    "for-each-ref",
    "--format=%(refname:short)",
    ...globs.map((g) => `refs/heads/${g}`)
  ]);
  if (r.status !== 0) return null;
  return nonEmptyLines(r.stdout).sort();
}
export {
  ancestry,
  enumerateReleaseRefs,
  git,
  headExists,
  nonEmptyLines,
  revParseSha,
  showFile
};
