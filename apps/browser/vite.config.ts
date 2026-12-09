import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const mcpNodeModules = path.resolve(here, "../../mcp/node_modules");

export default defineConfig({
  root: here,
  plugins: [react()],
  resolve: {
    alias: {
      react: path.join(mcpNodeModules, "react"),
      "react-dom": path.join(mcpNodeModules, "react-dom"),
    },
  },
  build: {
    outDir: path.resolve(here, "../../mcp/dist/studio-ui"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:4173",
    },
  },
});
