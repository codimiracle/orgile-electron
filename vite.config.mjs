import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// file:// 环境不允许 ES module（CORS 拦截 origin 'null'），
// 而 Vite 产物 HTML 默认给脚本标签加 type="module"；
// 本插件将其改写为经典脚本（产物本身即 IIFE，可直接执行）。
function classicScriptPlugin() {
  return {
    name: 'orgile-classic-script',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace(/ type="module" crossorigin/g, '')
        .replace(/ crossorigin/g, '')
        .replace(/ type="module"/g, '');
    },
  };
}

// 渲染层构建配置：产物输出到 dist/（Vite 默认名），由 main.js 经 file:// 加载。
// file:// 环境不允许 ES module，故以 IIFE 单文件输出；
// Vite 8（Rolldown）在 IIFE 下自动 codeSplitting:false，无需再设 inlineDynamicImports。
// base './' 保证资源引用为相对路径。
// 注意：Vite 8 仅在产物 format 为 es/cjs 时把 CSS 抽取为单独文件；IIFE 下若保持默认
// cssCodeSplit:true，CSS 会被内联进 JS 并以 createElement('style') 运行时注入。
// 设 cssCodeSplit:false 后 CSS 单独输出为 assets/style.css，且 vite:build-html 会向
// 产物 HTML 自动注入 <link rel="stylesheet">（本插件会顺带去掉其 crossorigin 属性，
// 避免 file:// 下的跨源加载语义）。
export default defineConfig({
  base: './',
  plugins: [react(), classicScriptPlugin()],
  build: {
    target: 'chrome100',
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: 'iife',
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
