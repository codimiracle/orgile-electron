'use strict';
/**
 * 预加载脚本：通过 contextBridge 向渲染层暴露受限的 window.orgile API。
 * 渲染层无 Node 能力（contextIsolation + 无 nodeIntegration），只能经此通道与主进程通信。
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = function (_event, payload) { cb(payload); };
  ipcRenderer.on(channel, listener);
  return function () { ipcRenderer.removeListener(channel, listener); };
}

contextBridge.exposeInMainWorld('orgile', {
  // 目录与扫描
  pickDir: function () { return ipcRenderer.invoke('dir:pick'); },
  scan: function (dir) { return ipcRenderer.invoke('dir:scan', dir); },
  replan: function (overrides) { return ipcRenderer.invoke('plan:replan', overrides); },
  // 任务执行
  execute: function (payload) { return ipcRenderer.invoke('job:execute', payload || {}); },
  cancel: function () { return ipcRenderer.invoke('job:cancel'); },
  resolveConflict: function (id, choice) { return ipcRenderer.invoke('conflict:resolve', { id: id, choice: choice }); },
  // 日志与撤销
  undoList: function () { return ipcRenderer.invoke('undo:list'); },
  undoRead: function (batchId) { return ipcRenderer.invoke('undo:read', batchId); },
  undoRun: function (batchId) { return ipcRenderer.invoke('undo:run', batchId); },
  logsInfo: function () { return ipcRenderer.invoke('logs:info'); },
  openLogs: function () { return ipcRenderer.invoke('logs:open'); },
  // 配置
  getConfig: function () { return ipcRenderer.invoke('config:get'); },
  saveConfig: function (cfg) { return ipcRenderer.invoke('config:save', cfg); },
  resetConfig: function () { return ipcRenderer.invoke('config:reset'); },
  ruleDefaults: function () { return ipcRenderer.invoke('rules:defaults'); },
  // 事件订阅（返回取消订阅函数）
  onProgress: function (cb) { return subscribe('job:progress', cb); },
  onConflictAsk: function (cb) { return subscribe('conflict:ask', cb); },
});
