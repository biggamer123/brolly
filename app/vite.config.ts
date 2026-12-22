import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works from any path, so the build can be hosted anywhere
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 1000 }, // nearly all of it is the Stellar SDK (223 kB gzipped)
  server: { port: 5173, fs: { allow: [".."] } }, // deployments/testnet.json is one level up
});
