import { defineConfig } from "electron-vite";
import { resolve } from "node:path";

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, "src/main/index.ts") },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, "src/preload/index.ts") },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    build: {
      rollupOptions: {
        // 多页：桌宠窗口 + 设置窗口
        input: {
          index: resolve(__dirname, "src/renderer/index.html"),
          settings: resolve(__dirname, "src/renderer/settings/index.html"),
          "quick-panel": resolve(__dirname, "src/renderer/quick-panel/index.html"),
          // P2-12 Step 2 的 POC 页（只在 XINCHONG_PIXI_POC 时被打开）
          "pixi-poc": resolve(__dirname, "src/renderer/pixi-poc/index.html"),
        },
      },
    },
  },
});
