'use strict';
/**
 * 目录扫描：仅扫描所选目录的一级直接子项（F2），不递归。
 * - 排除分类文件夹自身与配置的排除目录名（F3）
 * - 默认跳过隐藏/系统文件，可配置（F5）
 *   Windows 隐藏属性通过一次 PowerShell 查询批量获取；查询不可用时
 *   降级为“点号开头名称”规则（hiddenQueryFailed=true 时界面会提示）。
 * - 记录扫描错误（权限不足等，N4），不中断其余项目
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { excludedFolderNames } = require('./config');

/**
 * 查询目录下具有 Hidden/System 属性的名称集合（小写）。
 * 返回 Set；查询失败返回 null（调用方降级处理）。
 */
function windowsHiddenNames(dir) {
  const script =
    "$ErrorActionPreference='SilentlyContinue';" +
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;" +
    "Get-ChildItem -LiteralPath '" + String(dir).replace(/'/g, "''") + "' " +
    "-Force -Attributes Hidden,System | ForEach-Object { $_.Name }";
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    try {
      execFile('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024 },
        (err, stdout) => {
          if (err) return resolve(null);
          const set = new Set();
          for (const line of String(stdout).split(/\r?\n/)) {
            const t = line.trim();
            if (t) set.add(t.toLowerCase());
          }
          resolve(set);
        });
    } catch (e) {
      // spawn 本身被拒绝（如沙箱限制）：降级为点号规则（hiddenQueryFailed 由调用方置位）
      resolve(null);
    }
  });
}

async function scanDirectory(targetDir, cfg) {
  const res = {
    targetDir: targetDir,
    items: [],
    errors: [],
    skippedHidden: 0,
    excluded: [],
    hiddenQueryFailed: false,
  };
  try {
    const st = await fsp.stat(targetDir);
    if (!st.isDirectory()) {
      res.errors.push('目录不存在或不是文件夹：' + targetDir);
      return res;
    }
  } catch (e) {
    res.errors.push('目录不存在或不是文件夹：' + targetDir);
    return res;
  }
  const excluded = excludedFolderNames(cfg);
  const skipHidden = !!(cfg.scan && cfg.scan.skip_hidden !== false);

  let entries;
  try {
    entries = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch (e) {
    res.errors.push('无法扫描目录（权限不足或路径无效）：' + e.message);
    return res;
  }

  let hiddenSet = null;
  if (skipHidden && process.platform === 'win32') {
    hiddenSet = await windowsHiddenNames(targetDir);
    if (hiddenSet === null) res.hiddenQueryFailed = true;
  }

  for (const ent of entries) {
    const name = ent.name;
    try {
      if (excluded.has(name.toLowerCase())) {
        res.excluded.push(name);
        continue;
      }
      // 隐藏判断：点号开头名称始终视为隐藏；Windows 隐藏/系统属性（查询可用时）
      const dotHidden = name.startsWith('.');
      const attrHidden = !!(hiddenSet && hiddenSet.has(name.toLowerCase()));
      const hidden = dotHidden || attrHidden;
      if (skipHidden && hidden) {
        res.skippedHidden++;
        continue;
      }
      let isDir;
      try { isDir = ent.isDirectory(); } catch (e) { continue; }
      const p = path.join(targetDir, name);
      let size = null;
      if (!isDir) {
        try { size = (await fsp.stat(p)).size; } catch (e) { size = null; }
      }
      res.items.push({ name: name, path: p, isDir: isDir, size: size, hidden: hidden });
    } catch (e) {
      continue;
    }
  }
  res.items.sort((a, b) => {
    const x = a.name.toLowerCase();
    const y = b.name.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return res;
}

module.exports = { scanDirectory, windowsHiddenNames };
