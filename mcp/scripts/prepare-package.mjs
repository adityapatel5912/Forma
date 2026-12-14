import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const mcpDir = path.resolve(here, "..");
const repoRoot = path.resolve(mcpDir, "..");

const srcFontsDir = path.join(repoRoot, "assets", "fonts");
const destFontsDir = path.join(mcpDir, "assets", "fonts");

if (fs.existsSync(srcFontsDir)) {
  fs.mkdirSync(destFontsDir, { recursive: true });
  for (const entry of fs.readdirSync(srcFontsDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".ttf")) {
      fs.copyFileSync(path.join(srcFontsDir, entry.name), path.join(destFontsDir, entry.name));
    }
  }
}

for (const doc of ["LICENSE", "NOTICE", "README.md"]) {
  const src = path.join(repoRoot, doc);
  const dest = path.join(mcpDir, doc);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
}

for (const binRel of ["dist/mcp/server.js", "dist/cli/index.js"]) {
  const binPath = path.join(mcpDir, binRel);
  if (fs.existsSync(binPath)) {
    try {
      fs.chmodSync(binPath, 0o755);
    } catch {
      // Windows does not require POSIX execute bits.
    }
  }
}

console.error("[prepare-package] Synced fonts, docs, and bin permissions into mcp/");
