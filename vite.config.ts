import { defineConfig } from "vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { publicProject } from "./src/lib/publicProject";
import { fileURLToPath } from "node:url";

export default defineConfig(() => ({
  server: {
    host: "127.0.0.1",
    port: 8080,
  },
  optimizeDeps: {
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
    exclude: ["@electric-sql/pglite", "zod"],
  },
  plugins: [
    {
      name: "ccb-public-config",
      configResolved({ env }) {
        // Stop before serving or bundling client code with a privileged key.
        publicProject(env)
      },
    },
    dyadComponentTagger(), react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Resolve the ESM entry using Node, including pnpm junctions on Windows.
      // Keep its WASM and data files next to it without Vite prebundling.
      "zod": fileURLToPath(import.meta.resolve("zod")),
      "@electric-sql/pglite": fileURLToPath(import.meta.resolve("@electric-sql/pglite")),
    },
  },
}));
