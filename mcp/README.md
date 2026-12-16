<p align="center">
  <img src="https://raw.githubusercontent.com/adityapatel5912/Forma/main/assets/logo.jpg" width="96" alt="Forma logo" />
</p>

# `forma-mcp` — Forma Office Suite MCP Server (Slides + Sheets + Links)

**AI-agent-native PowerPoint (`.pptx`) & Excel (`.xlsx`) compiler + Browser Studio for MCP clients.**

`forma-mcp` compiles linked financial workbooks (`.xlsx` with live formulas, `@` semantic references, merged KPI banners, and native ECMA-376 charts) and editorial investor decks (`.pptx` with `IBM Plex` typography, 12-column `canvas` grids, native `<a:custGeom>` vectors, glued `<p:cxnSp>` connectors, and Keynote-style Morph transitions) inside a 32 MB QuickJS WASM sandbox—with **zero Rust, Cargo, LibreOffice, or headless Chrome required** (Node.js `22.18+` only).

---

## Quick Start

```bash
# Run directly via npx (no install needed)
npx -y forma-mcp --help

# Or install globally
npm install -g forma-mcp
forma-mcp --version
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "forma": {
      "command": "npx",
      "args": ["-y", "forma-mcp"]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "forma": {
      "command": "npx",
      "args": ["-y", "forma-mcp"]
    }
  }
}
```

### Generic MCP Clients & Streamable HTTP

- **Stdio (Fast Suite Mode):** `forma-mcp --domain suite`
- **Streamable HTTP (for web MCP clients):** `forma-mcp --http --port 3333` (connect to `http://127.0.0.1:3333/mcp`)

---

## Try Your First Prompt

> *"Using Forma, build a 3-tab SaaS ARR financial model (`v1.xlsx`) with live formulas and a linked 5-slide Series B investor deck (`v1.pptx`) using `editorial-serif` and `swiss-editorial-sheet`."*

Your agent calls `describe("suite")` once, then compiles both `v1.xlsx` and `v1.pptx` in a single `execute()` turn in under 1 second with live `forma.links` bindings and host-enforced `lockedByHuman` / `lockedRanges` protection.

---

## Links & Source

- **Live Browser Studio:** [https://forma-studio-beryl-theta.vercel.app](https://forma-studio-beryl-theta.vercel.app)
- **npm Package (`forma-mcp`):** [https://www.npmjs.com/package/forma-mcp](https://www.npmjs.com/package/forma-mcp)
- **GitHub Repository:** [https://github.com/adityapatel5912/Forma](https://github.com/adityapatel5912/Forma)
- **Full Documentation & Benchmarks:** [Forma README](https://github.com/adityapatel5912/Forma#readme)
- **License:** [MIT](https://github.com/adityapatel5912/Forma/blob/main/LICENSE)
