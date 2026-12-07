# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

Pre-MVP: specification, agent guardrails and brand assets are in place. The TypeScript workspace has not been scaffolded yet.

## Completed

- [x] Product and engineering specification (`FORMA_SPEC.md`)
- [x] Agent guardrails (`AGENTS.md`)
- [x] Brand assets (`assets/logo.png`, `assets/banner.png`)
- [x] Repository handbook (`README.md`)

## Next

- [ ] Scaffold the `mcp/` TypeScript workspace (`package.json`, `tsconfig.json`, `src/core/`, `src/sandbox/`, `src/mcp/`, `src/cli/`)
- [ ] Implement `schema.ts` (Zod deck/theme/archetype/motion schemas)
- [ ] Implement the eight deterministic slide archetypes
- [ ] Implement the overflow linter and 3-tier auto-fit
- [ ] Implement the `DeckEngineAdapter` with a mock TypeScript adapter
- [ ] Implement OOXML motion injection and the `.pptx` splicer with namespace-aware validation tests
- [ ] Wire the QuickJS sandbox and the single-tool MCP server

## Blockers

- None.
