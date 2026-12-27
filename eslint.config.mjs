import js from '@eslint/js';
import globals from 'globals';

// Orgile Electron 主线 ESLint 扁平配置（ESLint 10）。
// 按运行环境分层：Node CommonJS（engine/主进程/CLI/preload/测试）、Node ESM（构建配置）、
// 浏览器 ESM（渲染层）。第三方 vendored shadcn 组件（src/components/ui）与构建产物不纳入 lint。
// 规则调优以匹配本项目既有风格，避免对合法写法误报（见下方 rules 注释）。
export default [
  {
    ignores: ['dist/', 'node_modules/', 'src/components/ui/'],
  },
  js.configs.recommended,
  {
    rules: {
      // 空 catch 块是刻意的「出错即继续」语义（N7 逐项失败隔离），予以放行。
      'no-empty': ['error', { allowEmptyCatch: true }],
      // 未使用的 catch 绑定（catch (e) 而 e 不用）是 N7「逐项失败隔离」的刻意写法，不报告；
      // 位置型回调签名（如 resolver(item, dst)）中未用形参属正常，故不检查函数参数。
      'no-unused-vars': ['error', { caughtErrors: 'none', args: 'none' }],
      // 防御性初始化（let x = 默认值，随后各分支必覆盖）是有意风格；
      // no-useless-assignment 为较新且激进的规则，此处关闭。
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    // 探针 mock 运行于浏览器/jsdom 环境，需要浏览器全局（window/document/MouseEvent）。
    files: ['tests/_app_probe_mock.js'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
  },
];