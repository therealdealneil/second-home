import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ENV_FILES = ["apps/mobile/.env", "apps/web/.env.local"];

function pathsEqual(a, b) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const cwd = input.cwd || input.workspacePaths?.[0];

  if (cwd && existsSync(cwd)) {
    const commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
    }).trim();
    const topLevel = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
    }).trim();

    const mainRepoRoot = dirname(resolve(cwd, commonDir));
    const currentRoot = resolve(topLevel);

    // Only copy when inside a secondary worktree (not the main repo itself).
    if (!pathsEqual(mainRepoRoot, currentRoot)) {
      for (const relPath of ENV_FILES) {
        const src = resolve(mainRepoRoot, relPath);
        const dest = resolve(currentRoot, relPath);

        if (!existsSync(src) || !statSync(src).isFile()) {
          continue;
        }
        if (existsSync(dest)) {
          continue;
        }

        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(src, dest);
      }
    }
  }
} catch {
  // Fail open so a hook issue never blocks session startup.
}

// SessionStart hooks must emit valid JSON on stdout.
process.stdout.write("{}\n");
