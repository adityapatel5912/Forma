import fs from "node:fs";
import path from "node:path";
import officeParser from "officeparser";

const SUPPORTED_EXTS = new Set([".md", ".txt", ".docx", ".pdf"]);

/**
 * Extracts plain text from `.md`, `.txt`, `.docx`, or text `.pdf` on the host
 * and caches it under `.forma-cache/sources/<docName>.txt` for synchronous sandbox reads.
 */
export async function ingestSourceDocument(
  filePath: string,
  sourcesCacheDir: string,
): Promise<{ docName: string; chars: number; outPath: string }> {
  const absPath = path.resolve(filePath);
  const ext = path.extname(absPath).toLowerCase();
  if (!SUPPORTED_EXTS.has(ext)) {
    throw new Error(`Unsupported source file extension "${ext}". Supported: .md, .txt, .docx, .pdf`);
  }

  let text = "";
  if (ext === ".md" || ext === ".txt") {
    text = fs.readFileSync(absPath, "utf-8");
  } else {
    const parsed = await officeParser.parseOfficeAsync(absPath);
    text = typeof parsed === "string" ? parsed : String(parsed);
  }

  fs.mkdirSync(sourcesCacheDir, { recursive: true });
  const docName = path.basename(absPath);
  const outPath = path.join(sourcesCacheDir, `${docName}.txt`);
  fs.writeFileSync(outPath, text, "utf-8");

  return { docName, chars: text.length, outPath };
}

/**
 * Synchronously loads all pre-extracted source text files from `.forma-cache/sources/`.
 */
export function loadCachedSourcesSync(sourcesCacheDir: string): Record<string, string> {
  const sources: Record<string, string> = {};
  if (!fs.existsSync(sourcesCacheDir)) return sources;

  for (const entry of fs.readdirSync(sourcesCacheDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".txt")) {
      const originalName = entry.name.slice(0, -4);
      sources[originalName] = fs.readFileSync(
        path.join(sourcesCacheDir, entry.name),
        "utf-8",
      );
    }
  }
  return sources;
}
