# AGENTS.md — Forma Engineering Guardrails

Read `FORMA_SPEC.md` and `STATUS.md` before writing code. Update `STATUS.md` at the end of every milestone.

## Hard Constraints
1. **Stack:** TypeScript only inside `mcp/`. Target Node >= 22.18 / 24 LTS with `pnpm`. Never introduce Turborepo, Nx, headless Chrome, LibreOffice, `node:vm`, or `isolated-vm`.
2. **8 GB RAM Rule:** Never run `cargo build` or Rust compilation locally. Treat `engine/forma-cli.exe` (and `engine/forma.exe`) as pre-built external executables invoked through `src/core/adapter.ts`.
3. **Pure Core Separation:** Code inside `mcp/src/core/` must have ZERO React, Vite, or browser DOM imports so it runs identically in Node, CLI, stdio MCP, and AI Studio tests.
4. **Erasable TypeScript Only:** Never use TypeScript `enum`, `namespace`, or parameter properties anywhere in SDK/sandbox code—all code must pass Node's `module.stripTypeScriptTypes()`.
5. **Sync Sandbox Rule:** All `@forma/sdk` mutations exposed inside `quickjs-emscripten` MUST be strictly synchronous. Perform file I/O, `officeparser` ingest, and `.pptx` export on the host outside QuickJS.
6. **Lock & Passthrough Integrity:** Enforce `lockedByHuman` and `mode: "passthrough"` protection on the host side of the bridge. Never mutate locked slides or rewrite untouched passthrough XML geometry.
7. **OOXML Safety Checklist:** Every `.pptx` export path MUST:
   - Normalize `p:cNvPr/@id` inside `p:spTree` to unique sequential integers starting at 2 before injecting `<p:timing>`.
   - Maintain strict child ordering: `p:cSld` -> `p:clrMapOvr` -> `p:transition` -> `p:timing` -> `p:extLst`.
   - Prefix new media paths with `forma_`, target a blank `slideLayout`, and assign `p:sldId/@id >= 256` when splicing into existing `.pptx` files.
   - Pass a strict namespace-aware XML validation unit test before declaring any slide export task complete.
8. **Scope Discipline:** Slides-first MVP only. Do NOT build `.docx`/`.xlsx` writers, zipped `.forma` containers, `search()` MCP tools, or freeform drag-and-drop canvas editors in v1.
