'use strict';
/**
 * 手动下载并校验 Electron 二进制（用于无法执行 npm postinstall 的环境）。
 * 用法：node fetch-electron-binary.js
 * 下载完成后用 PowerShell 解压到 node_modules\electron\dist，并写入 path.txt（见 README）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIRROR = process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/';
const CACHE = process.env.ELECTRON_CACHE || path.join(__dirname, '..', '.electron-cache');

async function fetchBuffer(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + url);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(
    path.join(__dirname, 'node_modules', 'electron', 'package.json'), 'utf8'));
  const ver = pkg.version;
  const platform = process.platform === 'win32' ? 'win32' : process.platform;
  const arch = process.arch === 'x64' ? 'x64' : process.arch;
  const zipName = 'electron-v' + ver + '-' + platform + '-' + arch + '.zip';
  const base = MIRROR.replace(/\/+$/, '') + '/v' + ver + '/';

  fs.mkdirSync(CACHE, { recursive: true });
  const zipPath = path.join(CACHE, zipName);
  let buf;
  if (fs.existsSync(zipPath)) {
    buf = fs.readFileSync(zipPath);
    console.log('使用缓存：' + zipPath);
  } else {
    console.log('下载：' + base + zipName);
    buf = await fetchBuffer(base + zipName);
    fs.writeFileSync(zipPath, buf);
  }
  console.log('已获取 ' + (buf.length / 1048576).toFixed(1) + ' MB');

  const sums = (await fetchBuffer(base + 'SHASUMS256.txt')).toString('utf8');
  const line = sums.split(/\r?\n/).find((l) => l.trim().endsWith(zipName));
  if (!line) throw new Error('SHASUMS256.txt 中未找到 ' + zipName);
  const hm = line.match(/[0-9a-fA-F]{64}/);
  if (!hm) throw new Error('无法从 SHASUMS 行提取哈希：' + line);
  const expected = hm[0].toLowerCase();
  const actual = crypto.createHash('sha256').update(buf).digest('hex');
  if (expected !== actual) throw new Error('SHA256 校验失败：期望 ' + expected + '，实际 ' + actual);
  console.log('SHA256 校验通过：' + actual);
  console.log('ZIP 路径：' + zipPath);
}

main().catch((e) => { console.error(e); process.exit(1); });
