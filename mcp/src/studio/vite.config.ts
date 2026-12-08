import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  plugins: [react()],
  build: {
    outDir: path.resolve(here, "../../dist/studio-ui"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://localhost:4173",
    },
  },
});
