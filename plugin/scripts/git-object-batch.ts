import { execFileSync } from "node:child_process";

/** Read committed objects in one Git process. A missing object or failed read is null, never empty. */
export function readGitObjectsAt(root: string, specs: string[]): (string | null)[] {
  if (specs.length === 0) return [];
  let out: Buffer;
  try {
    out = execFileSync("git", ["-C", root, "cat-file", "--batch"], {
      input: specs.map((spec) => `${spec}\n`).join(""),
      maxBuffer: 1 << 30,
      stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    return specs.map(() => null);
  }

  const results: (string | null)[] = [];
  let pos = 0;
  const newline = 0x0a;
  for (let i = 0; i < specs.length; i++) {
    const headerEnd = out.indexOf(newline, pos);
    if (headerEnd < 0) {
      while (results.length < specs.length) results.push(null);
      break;
    }
    const parts = out.toString("utf8", pos, headerEnd).split(" ");
    if (parts.length === 3 && /^(blob|tree|commit|tag)$/.test(parts[1]!) && Number.isFinite(Number(parts[2]))) {
      const size = Number(parts[2]);
      const bodyStart = headerEnd + 1;
      if (bodyStart + size >= out.length) {
        results.push(null);
        pos = out.length;
        continue;
      }
      results.push(out.toString("utf8", bodyStart, bodyStart + size));
      pos = bodyStart + size + 1;
    } else {
      results.push(null);
      pos = headerEnd + 1;
    }
  }
  return results;
}
