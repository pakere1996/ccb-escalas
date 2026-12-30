import { defineConfig } from "vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { publicProject } from "./src/lib/publicProject";
import { fileURLToPath } from "node:url";

export default defineConfig(({ mode }) => ({
  publicDir: mode === 'teste-celular' || mode === 'painel-privado' ? false : 'public',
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
        publicProject(env, mode)
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (mode !== 'teste-celular' && mode !== 'painel-privado') return html
          if (mode === 'painel-privado') html = html.replace('/src/main.tsx','/src/private.tsx')
          return html.replace('<title>CCB Escalas</title>',
            '<meta name="robots" content="noindex,nofollow" /><title>CCB Escalas · Jardim Presidente</title>')
        },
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
