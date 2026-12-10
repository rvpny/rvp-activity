import { defineConfig } from "vite";

export default defineConfig({
  envDir: "../",
  server: {
    port: 5173,
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:3001",
      "/ws": { target: "ws://127.0.0.1:3001", ws: true },
      // Discord iframe calls go through /.proxy/*
      "/.proxy": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        ws: true,
        rewrite: (p) => p.replace(/^\/\.proxy/, "") || "/",
      },
    },
  },
});
