// Child entrypoint for invoking an imported build API inside a hard-bounded cgroup.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const modulePath = path.resolve(process.argv[2] ?? "");
const exportName = process.argv[3] ?? "";
const resultPath = path.resolve(process.argv[4] ?? "");
const args = JSON.parse(Buffer.from(process.argv[5] ?? "", "base64").toString("utf8"));
try {
  const mod = await import(pathToFileURL(modulePath));
  const result = await mod[exportName](...args);
  fs.writeFileSync(resultPath, JSON.stringify({ ok: true, result }), "utf8");
} catch (error) {
  fs.writeFileSync(resultPath, JSON.stringify({
    ok: false,
    error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
  }), "utf8");
  process.exitCode = 1;
}
