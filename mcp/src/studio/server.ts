import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PureTsPptxAdapter } from "../core/adapter.js";
import { lintDeck } from "../core/linter.js";
import {
  ArchetypeSchema,
  createDefaultDeck,
  DeckDocumentSchema,
  validateArchetypeSlots,
  type DeckDocument,
} from "../core/schema.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function loadOrCreateDeck(projectDir: string): { deckPath: string; deck: DeckDocument } {
  const deckPath = path.join(projectDir, "deck.forma.json");
  if (!fs.existsSync(deckPath)) {
    const starter = createDefaultDeck("Forma Studio Deck");
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(deckPath, JSON.stringify(starter, null, 2), "utf-8");
    return { deckPath, deck: starter };
  }
  const parsed = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
  return { deckPath, deck: parsed };
}

function buildStatePayload(deck: DeckDocument) {
  const lint = lintDeck(deck);
  const compiledSlides: Record<string, unknown> = {};
  for (const [id, slide] of lint.compiledSlides.entries()) {
    compiledSlides[id] = slide;
  }
  return {
    deck,
    lint: {
      ok: lint.ok,
      errors: lint.errors,
      warnings: lint.warnings,
    },
    compiledSlides,
  };
}

export async function startStudioServer(
  projectDir: string,
  port = 4173,
): Promise<http.Server> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const distStudio = path.resolve(here, "../../dist/studio-ui");

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];

    try {
      if (urlPath === "/api/deck" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck)));
        return;
      }

      if (urlPath.startsWith("/api/slide/") && req.method === "PUT") {
        const slideId = decodeURIComponent(urlPath.slice("/api/slide/".length));
        const body = JSON.parse(await readBody(req)) as {
          lockedByHuman?: boolean;
          slots?: Record<string, unknown>;
          remasterArchetype?: string;
        };

        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const idx = deck.slides.findIndex((s) => s.id === slideId);
        if (idx === -1) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: `Slide ${slideId} not found` }));
          return;
        }

        const slide = deck.slides[idx];
        if (typeof body.lockedByHuman === "boolean") {
          slide.lockedByHuman = body.lockedByHuman;
        }

        if (body.remasterArchetype && body.slots) {
          const arch = ArchetypeSchema.parse(body.remasterArchetype);
          const check = validateArchetypeSlots(arch, body.slots);
          if (!check.ok) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: check.error }));
            return;
          }
          deck.slides[idx] = {
            id: slide.id,
            mode: "native",
            lockedByHuman: slide.lockedByHuman,
            archetype: arch,
            slots: check.data,
          };
        } else if (body.slots && slide.mode === "native") {
          const check = validateArchetypeSlots(slide.archetype, body.slots);
          if (!check.ok) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: check.error }));
            return;
          }
          slide.slots = check.data;
        }

        fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck)));
        return;
      }

      if (urlPath === "/api/ai-chat" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          prompt?: string;
          slideIndex?: number;
          slideCount?: number;
          title?: string;
          apiKey?: string;
        };
        const prompt = (body.prompt ?? "").trim();
        const lower = prompt.toLowerCase();
        const actions: Array<{ command: string; params: Record<string, unknown> }> = [];
        let summary = `Forma Brain processed: "${prompt}"`;

        if (lower.includes("kpi") || lower.includes("metric")) {
          actions.push(
            { command: "slide.new", params: { layout: "titleOnly" } },
            {
              command: "shape.insert",
              params: { preset: "rect", rect: [50, 36, 860, 56], text: "Key Performance Metrics" },
            },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [50, 140, 266, 300], text: "ARR\n$4.2M\n+38% YoY" },
            },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [346, 140, 266, 300], text: "NRR\n124%\n+6 pts" },
            },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [642, 140, 266, 300], text: "Payback\n7.4 mo\n-2.1 mo" },
            },
          );
          summary = "Added a 3-card KPI metric slide via Forma Brain.";
        } else if (lower.includes("two-column") || lower.includes("two column") || lower.includes("compare")) {
          actions.push(
            { command: "slide.new", params: { layout: "titleOnly" } },
            {
              command: "shape.insert",
              params: { preset: "rect", rect: [50, 36, 860, 56], text: "Two-Column Comparison" },
            },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [50, 140, 415, 320], text: "Option A\n• Baseline approach\n• Higher manual effort" },
            },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [495, 140, 415, 320], text: "Forma AI\n• Deterministic archetypes\n• Instant lint + motion" },
            },
          );
          summary = "Added a Two-Column slide via Forma Brain.";
        } else if (lower.includes("dark")) {
          actions.push({ command: "view.dark", params: { on: true } });
          summary = "Switched workspace to Dark appearance.";
        } else if (lower.includes("fade") || lower.includes("transition")) {
          actions.push({ command: "slide.transition", params: { kind: "fade" } });
          summary = "Applied Fade transition to the active slide.";
        } else {
          actions.push(
            { command: "slide.new", params: { layout: "titleAndContent" } },
            {
              command: "shape.insert",
              params: { preset: "roundRect", rect: [64, 64, 832, 84], text: prompt || "New Slide" },
            },
          );
          summary = `Created a slide for "${prompt}" on deck "${body.title ?? "Untitled"}".`;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ summary, actions, creditsUsed: 1 }));
        return;
      }

      if (urlPath === "/api/export" && req.method === "POST") {
        const { deck } = loadOrCreateDeck(projectDir);
        const adapter = new PureTsPptxAdapter();
        const exported = await adapter.exportPptx(deck, { projectDir });
        const outPath = path.join(projectDir, "deck.pptx");
        fs.writeFileSync(outPath, exported.buffer);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, outPath, validatedSlides: exported.validatedSlides }));
        return;
      }

      // Serve built static studio assets
      const safeRel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const filePath = path.join(distStudio, safeRel);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      const fallbackHtml = path.join(distStudio, "index.html");
      if (fs.existsSync(fallbackHtml)) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        fs.createReadStream(fallbackHtml).pipe(res);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Studio bundle not built. Run `pnpm build:studio` inside mcp/.");
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      console.log(`Forma Inspector Studio running at http://127.0.0.1:${port}`);
      resolve();
    });
  });

  return server;
}
