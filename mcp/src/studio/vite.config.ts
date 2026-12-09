import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const browserRoot = path.resolve(here, "../../../apps/browser");
const mcpNodeModules = path.resolve(here, "../../node_modules");

export default defineConfig({
  root: browserRoot,
  plugins: [react()],
  resolve: {
    alias: {
      react: path.join(mcpNodeModules, "react"),
      "react-dom": path.join(mcpNodeModules, "react-dom"),
    },
  },
  build: {
    outDir: path.resolve(here, "../../dist/studio-ui"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:4173",
    },
  },
});
