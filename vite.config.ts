import { defineConfig } from 'vite';

/**
 * Vite 配置。
 * 职责：开发服务器与生产构建；保持 Tauri 友好（相对 base、不清屏、固定端口）。
 */
export default defineConfig({
  base: './',
  clearScreen: false,
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
  },
});