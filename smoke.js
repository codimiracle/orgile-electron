'use strict';
/**
 * GUI 冒烟自检（electron . --smoke 或 ORGILE_SMOKE=1 时由 main.js 调用）。
 *
 * 窗口加载完成后自动验证：preload API 存在、config:get / dir:scan+plan IPC 往返、
 * 渲染层 DOM 就绪（[data-testid="app-ready"]）、扫描视图渲染，
 * 并截取预览/设置/界面三张截图；结果写入 docs/smoke-result.json 后退出应用。
 *
 * 依赖 Electron 运行环境（app/BrowserWindow），不能在纯 node 下执行；
 * 受限沙箱无法启动 Electron 时，渲染层逻辑改由 tests/renderer.test.js（jsdom）覆盖。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

/** 对给定窗口执行冒烟自检；每步结果收集入 report，最后落盘并退出。 */
function runSmoke(win) {
  const report = { steps: [] };

  function step(name, fn) {
    return fn().then(function (v) {
      report.steps.push({ name: name, ok: true, value: v == null ? '' : v });
    }).catch(function (e) {
      report.steps.push({ name: name, ok: false, error: String((e && e.message) || e) });
    });
  }

  function finish() {
    try {
      const outDir = path.join(__dirname, 'docs');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'smoke-result.json'), JSON.stringify(report, null, 2), 'utf8');
    } catch (e) { /* ignore */ }
    console.log('SMOKE RESULT: ' + report.steps.map(function (s) {
      return s.name + ':' + (s.ok ? 'OK' : 'FAIL(' + s.error + ')');
    }).join(' | '));
    app.quit();
  }

  let dir = null;
  let done = false;
  function once() {
    if (done) return;
    done = true;
    if (dir) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
    finish();
  }
  setTimeout(function () {
    if (!done) report.steps.push({ name: '超时', ok: false, error: '冒烟自检超时（30s）' });
    once();
  }, 30000).unref();

  win.webContents.once('did-finish-load', function () {
    (async function () {
      try {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_smoke_app_'));
        fs.writeFileSync(path.join(dir, 'a.mp4'), 'x');
        fs.writeFileSync(path.join(dir, 'song.mp3'), 'x');
        fs.mkdirSync(path.join(dir, 'DemoFolder'));
        fs.writeFileSync(path.join(dir, 'DemoFolder', 'UnityPlayer.dll'), 'x');
        fs.mkdirSync(path.join(dir, 'DemoFolder', 'Demo_Data'));

        await step('preload API 存在', async function () {
          const t = await win.webContents.executeJavaScript('typeof window.orgile');
          if (t !== 'object') throw new Error('window.orgile 类型：' + t);
          return t;
        });
        await step('config:get IPC', async function () {
          const r = await win.webContents.executeJavaScript('window.orgile.getConfig()');
          if (!r || !r.config || !Array.isArray(r.config.categories)) throw new Error('config 结构异常');
          return 'categories=' + r.config.categories.length +
            ', rules=' + (Array.isArray(r.config.folder_rules) ? r.config.folder_rules.length : 'N/A');
        });
        await step('dir:scan + plan IPC', async function () {
          const r = await win.webContents.executeJavaScript('window.orgile.scan(' + JSON.stringify(dir) + ')');
          if (!r.scan || r.scan.count !== 3) throw new Error('扫描项数异常：' + JSON.stringify(r.scan && r.scan.count));
          const names = r.plan.items.map(function (p) { return p.name + '→' + p.categoryId; }).join(', ');
          return 'count=' + r.scan.count + ' [' + names + ']';
        });
        await step('渲染层 DOM 就绪', async function () {
          // React 渲染层：轮询等待 [data-testid="app-ready"] 根节点出现
          const t = await win.webContents.executeJavaScript(
            'new Promise(function (resolve) { var t0 = Date.now(); (function poll() { var el = document.querySelector(\'[data-testid="app-ready"]\'); if (el) resolve(\'ok\'); else if (Date.now() - t0 > 8000) resolve(\'missing\'); else setTimeout(poll, 100); })(); })');
          if (t !== 'ok') throw new Error('渲染层元素缺失');
          return t;
        });
        await step('渲染层扫描视图', async function () {
          await win.webContents.executeJavaScript('window.__orgile.doScan(' + JSON.stringify(dir) + ')');
          await new Promise(function (r) { setTimeout(r, 400); });
          return 'rendered';
        });
        await step('预览界面截图', async function () {
          const img = await win.webContents.capturePage();
          const out = path.join(__dirname, 'docs', 'smoke-preview.png');
          fs.writeFileSync(out, img.toPNG());
          return out;
        });
        await step('设置页截图', async function () {
          await win.webContents.executeJavaScript('window.__orgile.openSettings()');
          await new Promise(function (r) { setTimeout(r, 400); });
          const img = await win.webContents.capturePage();
          const out = path.join(__dirname, 'docs', 'smoke-settings.png');
          fs.writeFileSync(out, img.toPNG());
          await win.webContents.executeJavaScript('window.__orgile.closeSettings()');
          return out;
        });
        await step('界面截图', async function () {
          const img = await win.webContents.capturePage();
          const out = path.join(__dirname, 'docs', 'smoke.png');
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, img.toPNG());
          return out;
        });
      } catch (e) {
        report.steps.push({ name: '冒烟异常', ok: false, error: String((e && e.message) || e) });
      }
      once();
    })();
  });
}

module.exports = { runSmoke: runSmoke };