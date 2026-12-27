import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = __dirname;
const outDir = path.resolve(rootDir, "docs");

const UNUSED_PUBLIC_FILES = ["file.svg", "globe.svg", "window.svg"];

function finalizeStaticPagesPlugin(): Plugin {
  return {
    name: "finalize-static-pages",
    closeBundle() {
      if (!fs.existsSync(outDir)) return;

      // Ensure GitHub Pages serves all static files without Jekyll processing
      fs.writeFileSync(path.join(outDir, ".nojekyll"), "", "utf8");

      // Provide 404.html fallback for GitHub Pages / Cloudflare Pages
      const indexHtml = path.join(outDir, "index.html");
      const notFoundHtml = path.join(outDir, "404.html");
      if (fs.existsSync(indexHtml)) {
        fs.copyFileSync(indexHtml, notFoundHtml);
      }

      // Clean up unused template icons from deploy folder
      for (const file of UNUSED_PUBLIC_FILES) {
        const target = path.join(outDir, file);
        if (fs.existsSync(target)) {
          fs.rmSync(target, { force: true });
        }
      }
    },
  };
}

export default defineConfig({
  root: path.resolve(rootDir, "web"),
  base: "./",
  publicDir: path.resolve(rootDir, "public"),
  plugins: [react(), finalizeStaticPagesPlugin()],
  resolve: {
    alias: {
      "@": rootDir,
    },
  },
  css: {
    postcss: rootDir,
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2020",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("pdfjs-dist")) return "pdfjs";
          if (id.includes("pdf-lib")) return "pdf-lib";
          if (id.includes("@dnd-kit")) return "dnd-kit";
          return undefined;
        },
      },
    },
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
