'use strict';
/**
 * Electron 主进程：窗口管理、IPC 服务、任务执行、冲突询问与进度通知（组织者：装配与分发）。
 * GUI 冒烟自检（--smoke 模式的 runSmoke）见 smoke.js。
 *
 * IPC 通道（invoke/handle）：
 *   dir:pick / dir:scan / plan:replan / job:execute / job:cancel / conflict:resolve /
 *   undo:list / undo:read / undo:run / logs:info / logs:open /
 *   config:get / config:save / config:reset
 * 事件通道（主进程 → 渲染层）：
 *   job:progress  {done,total,name,status}
 *   conflict:ask  {id,kind,name,src,dst,message}  → 渲染层弹窗 → conflict:resolve {id,choice}
 */

const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');

const { runSmoke } = require('./smoke');
const { defaultConfigPath, loadConfig, saveConfig, resetConfig, defaultFolderRules } = require('./engine/config');
const { scanDirectory } = require('./engine/scanner');
const { buildPlan } = require('./engine/planner');
const { Executor, sanitizeConflictChoice } = require('./engine/executor');
const { undoBatch } = require('./engine/undo');
const { LogStore } = require('./engine/logstore');

let win = null;
let cfg = null;         // 当前配置（启动时加载，保存/重置时更新）
let lastScan = null;    // 最近一次扫描结果
let currentJob = null;  // { cancelled, done, asks: Map<id, resolve>, seq }

// 冒烟模式：electron . --smoke —— 加载窗口后自动验证 preload/IPC/渲染层并截图，随后退出（自检逻辑见 smoke.js）
const SMOKE = process.argv.indexOf('--smoke') >= 0 || process.env.ORGILE_SMOKE === '1';

// ---------- 工具 ----------

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

async function ensureConfig() {
  if (!cfg) cfg = loadConfig();
  return cfg;
}

function logstoreFor() {
  return new LogStore(cfg, lastScan ? lastScan.targetDir : null);
}

function scanView(scan) {
  return {
    targetDir: scan.targetDir,
    errors: scan.errors,
    skippedHidden: scan.skippedHidden,
    excluded: scan.excluded,
    hiddenQueryFailed: scan.hiddenQueryFailed,
    count: scan.items.length,
  };
}

function planView(plan) {
  const catNames = {};
  for (const c of (cfg && cfg.categories) || []) catNames[c.id] = c.name;
  return {
    targetDir: plan.targetDir,
    movedCount: plan.movedCount,
    skippedCount: plan.skippedCount,
    conflictCount: plan.conflictCount,
    items: plan.items.map(function (p) {
      return {
        name: p.item.name,
        path: p.item.path,
        isDir: p.item.isDir,
        size: p.item.size,
        categoryId: p.categoryId,
        categoryName: catNames[p.categoryId] || p.categoryId,
        tier: p.tier,
        reason: p.reason,
        manual: p.manual,
        targetPath: p.targetPath,
        conflict: p.conflict,
        status: p.status,
        selected: p.selected,
      };
    }),
  };
}

function makeJobState() {
  return { cancelled: false, done: false, asks: new Map(), seq: 0 };
}

/** 向渲染层发起冲突询问，等待 conflict:resolve。 */
function askConflict(job, info) {
  return new Promise(function (resolve) {
    job.seq++;
    const id = 'ask_' + job.seq + '_' + Date.now();
    job.asks.set(id, resolve);
    send('conflict:ask', Object.assign({ id: id }, info));
  });
}

function resolveAsk(job, id, choice) {
  const fn = job && job.asks.get(id);
  if (!fn) return false;
  job.asks.delete(id);
  fn(sanitizeConflictChoice(choice));
  return true;
}

function cancelCurrentJob() {
  if (!currentJob) return false;
  currentJob.cancelled = true;
  for (const fn of currentJob.asks.values()) fn('abort');
  currentJob.asks.clear();
  return true;
}

function progressSender(job) {
  return async function (done, total, name, status) {
    send('job:progress', { done: done, total: total, name: name, status: status });
  };
}

// ---------- IPC ----------

function registerIpc() {
  ipcMain.handle('dir:pick', async function () {
    const r = await dialog.showOpenDialog(win, {
      title: '选择要整理的目录',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return r.filePaths[0];
  });

  ipcMain.handle('dir:scan', async function (_e, dir) {
    await ensureConfig();
    if (!dir || typeof dir !== 'string') throw new Error('请提供目录路径');
    const scan = await scanDirectory(dir, cfg);
    lastScan = scan;
    const plan = buildPlan(scan, cfg, {});
    return { scan: scanView(scan), plan: planView(plan), config: cfg };
  });

  ipcMain.handle('plan:replan', async function (_e, overrides) {
    await ensureConfig();
    if (!lastScan) throw new Error('请先扫描目录');
    const plan = buildPlan(lastScan, cfg, overrides || {});
    return planView(plan);
  });

  ipcMain.handle('job:execute', async function (_e, payload) {
    await ensureConfig();
    if (!lastScan) throw new Error('请先扫描目录');
    if (currentJob && !currentJob.done) throw new Error('已有任务正在执行');
    payload = payload || {};
    const overrides = payload.overrides || {};
    const plan = buildPlan(lastScan, cfg, overrides);
    let selectedSet = null;
    if (Array.isArray(payload.selected)) {
      selectedSet = new Set(payload.selected);
    } else {
      selectedSet = new Set();
      for (const p of plan.items) if (p.status === 'pending') selectedSet.add(p.item.path);
    }
    const pendingCount = plan.items.filter(function (p) {
      return p.status === 'pending' && selectedSet.has(p.item.path);
    }).length;
    if (pendingCount === 0) throw new Error('没有可执行的项目（请勾选至少一个待移动项目）');

    const logstore = logstoreFor();
    const job = makeJobState();
    currentJob = job;
    const resolver = async function (item, dst) {
      const it = item && item.item ? item.item : null;
      return askConflict(job, {
        kind: 'move',
        name: it ? it.name : path.basename(dst),
        src: it ? it.path : '',
        dst: dst,
        message: '目标位置已存在同名项，如何处理？',
      });
    };
    const executor = new Executor(cfg, logstore, resolver);
    let result;
    try {
      result = await executor.execute(plan, selectedSet, progressSender(job), function () {
        return job.cancelled;
      });
    } finally {
      job.done = true;
      if (currentJob === job) currentJob = null;
    }
    return {
      batchId: result.batchId,
      movedCount: result.moved.length,
      skippedCount: result.skipped.length,
      failed: result.failed,
      cancelled: result.cancelled,
      summary: result.summary,
    };
  });

  ipcMain.handle('job:cancel', async function () {
    return cancelCurrentJob();
  });

  ipcMain.handle('conflict:resolve', async function (_e, payload) {
    if (!currentJob) return false;
    return resolveAsk(currentJob, payload && payload.id, payload && payload.choice);
  });

  ipcMain.handle('undo:list', async function () {
    await ensureConfig();
    return logstoreFor().listBatches();
  });

  ipcMain.handle('undo:read', async function (_e, batchId) {
    await ensureConfig();
    if (!batchId) throw new Error('请提供批次编号');
    return logstoreFor().readRecords(String(batchId));
  });

  ipcMain.handle('undo:run', async function (_e, batchId) {
    await ensureConfig();
    if (currentJob && !currentJob.done) throw new Error('已有任务正在执行');
    if (!batchId) throw new Error('请提供批次编号');
    const logstore = logstoreFor();
    const batch = logstore.listBatches().find(function (b) { return b.batchId === String(batchId); });
    if (!batch) throw new Error('批次不存在：' + batchId);
    const job = makeJobState();
    currentJob = job;
    const resolver = async function (dst) {
      return askConflict(job, {
        kind: 'undo',
        name: path.basename(dst),
        src: '',
        dst: dst,
        message: '原位置已被占用，如何处理？',
      });
    };
    let result;
    try {
      result = await undoBatch(logstore, cfg, batch, resolver, progressSender(job), function () {
        return job.cancelled;
      });
    } finally {
      job.done = true;
      if (currentJob === job) currentJob = null;
    }
    return {
      batchId: result.batchId,
      restoredCount: result.restored.length,
      skippedCount: result.skipped.length,
      failed: result.failed,
      cancelled: result.cancelled,
      summary: result.summary,
    };
  });

  ipcMain.handle('logs:info', async function () {
    await ensureConfig();
    const ls = logstoreFor();
    return { logDir: ls.logDir, csvPath: ls.csvPath, batchDir: ls.batchDir };
  });

  ipcMain.handle('logs:open', async function () {
    await ensureConfig();
    const ls = logstoreFor();
    ls.ensure();
    const err = await shell.openPath(ls.csvPath);
    if (err) throw new Error(err);
    return ls.csvPath;
  });

  ipcMain.handle('config:get', async function () {
    await ensureConfig();
    return { config: cfg, configPath: defaultConfigPath() };
  });

  ipcMain.handle('config:save', async function (_e, next) {
    await ensureConfig();
    if (!next || typeof next !== 'object') throw new Error('配置必须是对象');
    saveConfig(next); // 校验 + 原子写入默认路径；saveConfig 会就地规范化 next
    cfg = next;
    return cfg;
  });

  ipcMain.handle('config:reset', async function () {
    cfg = resetConfig();
    return cfg;
  });

  // 默认识别规则（设置页“恢复默认识别规则”用；渲染层不能直接 require 引擎）
  ipcMain.handle('rules:defaults', async function () {
    return defaultFolderRules();
  });
}

// ---------- 窗口与应用 ----------

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 880,
    minHeight: 560,
    title: '一级目录自动整理工具',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  // 渲染层由 Vite 构建到 dist/（npm run build:web）；未构建时提示并退出
  const distIndex = path.join(__dirname, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    dialog.showMessageBoxSync({
      type: 'error',
      title: '一级目录自动整理工具',
      message: '渲染层尚未构建',
      detail: '请先在 electron 目录运行：npm run build:web，然后再启动（npm start）。',
    });
    app.quit();
    return;
  }
  win.loadFile(distIndex);
  win.on('closed', function () { win = null; });
  if (SMOKE) runSmoke(win);
}

app.whenReady().then(function () {
  Menu.setApplicationMenu(null);
  registerIpc();
  createWindow();
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
