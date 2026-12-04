import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { alias: { "@shared": fileURLToPath(new URL("../../src/shared", import.meta.url)) } },
  build: {
    target: "node24",
    outDir: "scripts/muse-bridge/dist",
    emptyOutDir: true,
    lib: { entry: "scripts/muse-bridge/main.ts", formats: ["es"], fileName: () => "main.js" },
    rollupOptions: {
      external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("@shared/"),
    },
    minify: false,
  },
});
