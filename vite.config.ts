import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import tailwindcss from "tailwindcss";
import { defineConfig } from "vite";

export default defineConfig({
  base: "",
  root: "./src/ui",
  build: { outDir: "../../.ntli/site/static/ui" },
  plugins: [react()],
  // The prompt builder reads the files in templates/ as text.
  server: { strictPort: true, fs: { allow: ["../.."] } },
  css: { devSourcemap: true, postcss: { plugins: [autoprefixer, tailwindcss] } },
});
