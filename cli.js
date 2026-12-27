'use strict';
/**
 * 一级目录自动整理工具 —— 命令行入口（移植自 Python 版 main.py 的 CLI 部分）。
 *
 * 用法：node cli.js scan <目录>
 *       node cli.js run  <目录> [--conflict ask|rename|skip] [--yes]
 *       node cli.js undo <目录> [--batch 批次ID] [--yes]
 *       node cli.js logs <目录>
 * 公共选项：--config 配置文件路径（默认应用数据目录下的 config.json）
 * 图形界面：npm start（electron .）
 */

const fs = require('fs');
const path = require('path');
const readline = require('node:readline');

const { loadConfig } = require('./engine/config');
const { scanDirectory } = require('./engine/scanner');
const { buildPlan, normcase } = require('./engine/planner');
const { Executor } = require('./engine/executor');
const { undoBatch } = require('./engine/undo');
const { LogStore } = require('./engine/logstore');

// ---------- 输出辅助 ----------

function isWideCodePoint(cp) {
  return (cp >= 0x1100 && cp <= 0x115F) ||
    (cp >= 0x2E80 && cp <= 0x303E) ||
    (cp >= 0x3041 && cp <= 0x33FF) ||
    (cp >= 0x3400 && cp <= 0x4DBF) ||
    (cp >= 0x4E00 && cp <= 0x9FFF) ||
    (cp >= 0xA000 && cp <= 0xA4CF) ||
    (cp >= 0xAC00 && cp <= 0xD7A3) ||
    (cp >= 0xF900 && cp <= 0xFAFF) ||
    (cp >= 0xFE30 && cp <= 0xFE4F) ||
    (cp >= 0xFF00 && cp <= 0xFF60) ||
    (cp >= 0xFFE0 && cp <= 0xFFE6) ||
    (cp >= 0x20000 && cp <= 0x2FFFD) ||
    (cp >= 0x30000 && cp <= 0x3FFFD);
}

function displayWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += isWideCodePoint(ch.codePointAt(0)) ? 2 : 1;
  return w;
}

function pad(s, width) {
  return String(s) + ' '.repeat(Math.max(0, width - displayWidth(s)));
}

function fmtSize(n) {
  if (n == null) return '-';
  let v = n;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  for (let i = 0; i < units.length; i++) {
    if (v < 1024 || i === units.length - 1) {
      // 与 GUI（src/lib/utils.js fmtSize）口径一致：GB 及以上保留两位小数
      const digits = i >= 3 ? 2 : 1;
      return i === 0 ? Math.round(v) + units[i] : v.toFixed(digits) + units[i];
    }
    v /= 1024;
  }
  return String(n);
}

function catNames(cfg) {
  const m = {};
  for (const c of cfg.categories) m[c.id] = c.name;
  return m;
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
}

function printScan(target, scan, plan, cfg) {
  const names = catNames(cfg);
  console.log('目录：' + target);
  console.log('扫描结果：' + scan.items.length + ' 个一级项目（跳过隐藏文件 ' + scan.skippedHidden +
    ' 个，排除分类/内置文件夹 ' + scan.excluded.length + ' 个）');
  for (const e of scan.errors) console.log('扫描错误：' + e);
  if (!plan.items.length) {
    console.log('没有可整理的项目。');
    return;
  }
  const byCat = new Map();
  for (const p of plan.items) {
    if (!byCat.has(p.categoryId)) byCat.set(p.categoryId, []);
    byCat.get(p.categoryId).push(p);
  }
  for (const c of cfg.categories) {
    const group = byCat.get(c.id);
    if (!group) continue;
    console.log('');
    console.log('【' + c.name + '】(' + group.length + ')');
    for (const p of group) {
      let status = p.status === 'pending' ? '待移动' : '已整理';
      if (p.status === 'pending' && p.conflict) status += '（冲突：目标已存在同名项）';
      const mark = p.manual ? '*' : ' ';
      const relTarget = path.relative(target, p.targetPath);
      const reason = p.status === 'pending' ? '（' + p.reason + '）' : '';
      console.log('  ' + mark + ' ' +
        pad(p.item.name, 30) + ' ' +
        pad(p.item.isDir ? '文件夹' : '文件', 6) + ' ' +
        pad(fmtSize(p.item.size), 9) + ' ' +
        pad(names[p.categoryId] || p.categoryId, 8) + ' ' +
        pad(relTarget, 34) + ' ' +
        status + reason);
    }
  }
  console.log('');
  console.log('统计：预计移动 ' + plan.movedCount + '，跳过 ' + plan.skippedCount + '，冲突 ' + plan.conflictCount);
}

// ---------- 交互 ----------

let rl = null;
function ensureRl() {
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return rl;
}

function ask(question) {
  return new Promise(function (resolve) { ensureRl().question(question, resolve); });
}

/** CLI 冲突询问解析器（仅在策略为 ask 且冲突时调用）。 */
function consoleResolver() {
  return async function () {
    for (;;) {
      const ans = (await ask('  [R]重命名 / [S]跳过 / [Q]取消全部？ ')).trim().toLowerCase();
      if (ans === 'r' || ans === 'rename') return 'rename';
      if (ans === 's' || ans === 'skip') return 'skip';
      if (ans === 'q' || ans === 'quit' || ans === 'abort') return 'abort';
    }
  };
}

function progressCb(done, total, name, status) {
  console.log('进度 ' + done + '/' + total + '：' + name + '（' + status + '）');
}

// ---------- 子命令 ----------

async function cmdScan(target, cfg) {
  const scan = await scanDirectory(target, cfg);
  if (!isDirectory(target)) {
    for (const e of scan.errors) console.error('错误：' + e);
    return 1;
  }
  const plan = buildPlan(scan, cfg);
  printScan(target, scan, plan, cfg);
  return 0;
}

async function cmdRun(target, cfg, args) {
  if (!isDirectory(target)) {
    console.error('错误：目录不存在或不是文件夹：' + target);
    return 1;
  }
  const scan = await scanDirectory(target, cfg);
  for (const e of scan.errors) console.error('扫描错误：' + e);
  const plan = buildPlan(scan, cfg);
  printScan(target, scan, plan, cfg);
  const targets = plan.items.filter(function (p) { return p.status === 'pending'; });
  if (!targets.length) {
    console.log('没有需要移动的项目。');
    return 0;
  }
  const conflicts = targets.filter(function (p) { return p.conflict; });
  const interactive = !!process.stdin.isTTY;
  if (conflicts.length && cfg.conflict_policy === 'ask' && !interactive) {
    console.error('错误：存在 ' + conflicts.length + ' 个冲突且当前为非交互环境，请使用 --conflict rename 或 --conflict skip。');
    return 1;
  }
  if (!args.yes) {
    if (interactive) {
      const ans = (await ask('即将移动 ' + targets.length + ' 个项目（冲突 ' + conflicts.length + ' 个），确认执行？[y/N] ')).trim().toLowerCase();
      if (ans !== 'y' && ans !== 'yes') {
        console.log('已取消。');
        return 0;
      }
    } else {
      console.error('错误：非交互环境需要 --yes 才能执行。');
      return 1;
    }
  }
  const log = new LogStore(cfg, target);
  const resolver = cfg.conflict_policy === 'ask'
    ? consoleResolver()
    : null;
  const executor = new Executor(cfg, log, resolver);
  const selected = new Set(targets.map(function (p) { return p.item.path; }));
  const result = await executor.execute(plan, selected, progressCb, null);
  console.log('');
  console.log('执行完成：移动 ' + result.moved.length + '，跳过 ' + result.skipped.length +
    '，失败 ' + result.failed.length + (result.cancelled ? '（已取消）' : ''));
  for (const f of result.failed) console.log('  失败：' + f.path + ' —— ' + f.error);
  console.log('批次：' + result.batchId + '（日志目录：' + log.logDir + '）');
  return result.failed.length ? 2 : 0;
}

async function cmdUndo(target, cfg, args) {
  const log = new LogStore(cfg, isDirectory(target) ? target : null);
  let batches = log.listBatches();
  if (target && isDirectory(target)) {
    const norm = normcase(path.resolve(target));
    const same = batches.filter(function (b) {
      if (!b.targetDir) return false;
      return normcase(path.resolve(b.targetDir)) === norm;
    });
    if (same.length) batches = same;
  }
  if (!batches.length) {
    console.error('没有找到可撤销的批次。');
    return 1;
  }
  let batch;
  if (args.batch) {
    const picked = batches.filter(function (b) { return b.batchId === args.batch; });
    if (!picked.length) {
      console.error('错误：未找到批次 ' + args.batch);
      return 1;
    }
    batch = picked[0];
  } else {
    batch = batches[0];
  }
  if (batch.kind !== 'move') {
    console.error('错误：批次 ' + batch.batchId + ' 不是整理批次（kind=' + batch.kind + '），无法撤销。');
    return 1;
  }
  if (batch.moved === 0) {
    console.log('批次 ' + batch.batchId + ' 没有成功移动的项目，无需撤销。');
    return 0;
  }
  const interactive = !!process.stdin.isTTY;
  if (!args.yes) {
    if (!interactive) {
      console.error('错误：非交互环境需要 --yes 才能执行。');
      return 1;
    }
    const ans = (await ask('即将撤销批次 ' + batch.batchId + '（' + batch.started + '，含 ' +
      batch.moved + ' 个成功移动项），恢复原位置？[y/N] ')).trim().toLowerCase();
    if (ans !== 'y' && ans !== 'yes') {
      console.log('已取消。');
      return 0;
    }
  }
  const resolver = cfg.conflict_policy === 'ask' ? consoleResolver() : null;
  const result = await undoBatch(log, cfg, batch, resolver, progressCb, null);
  console.log('');
  console.log('撤销完成：恢复 ' + result.restored.length + '，跳过 ' + result.skipped.length +
    '，失败 ' + result.failed.length + (result.cancelled ? '（已取消）' : ''));
  for (const f of result.failed) console.log('  失败：' + f.path + ' —— ' + f.error);
  return result.failed.length ? 2 : 0;
}

function cmdLogs(target, cfg) {
  const log = new LogStore(cfg, target && isDirectory(target) ? target : null);
  const batches = log.listBatches();
  if (!batches.length) {
    console.log('暂无批次记录。日志目录：' + log.logDir);
    return 0;
  }
  console.log('日志目录：' + log.logDir);
  console.log(pad('批次', 30) + pad('类型', 6) + pad('时间', 20) + pad('目录', 30) + '移动/跳过/失败');
  for (const b of batches) {
    console.log(pad(b.batchId, 30) + pad(b.kindLabel || b.kind, 6) + pad(b.started, 20) +
      pad(b.targetDir || '-', 30) +
      b.moved + '/' + b.skipped + '/' + b.failed + (b.cancelled ? '（已取消）' : ''));
  }
  return 0;
}

// ---------- 入口 ----------

function printUsage() {
  console.log('一级目录自动整理工具（CLI）');
  console.log('用法：node cli.js <scan|run|undo|logs> <目录> [选项]');
  console.log('选项：');
  console.log('  --config <路径>                配置文件（默认应用数据目录下的 config.json）');
  console.log('  --conflict <ask|rename|skip>   覆盖冲突策略');
  console.log('  --yes                          跳过确认');
  console.log('  --batch <批次ID>               撤销指定批次');
  console.log('图形界面：npm start（或 npx electron .）');
}

function parseArgs(argv) {
  const args = { command: null, target: null, config: null, conflict: null, yes: false, batch: null, help: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') args.config = argv[++i];
    else if (a === '--conflict') args.conflict = argv[++i];
    else if (a === '--yes') args.yes = true;
    else if (a === '--batch') args.batch = argv[++i];
    else if (a === '-h' || a === '--help') args.help = true;
    else rest.push(a);
  }
  args.command = rest[0] || null;
  args.target = rest[1] || null;
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return 0;
  }
  if (!args.command) {
    printUsage();
    console.log('提示：图形界面请使用 npm start。');
    return 1;
  }
  if (['scan', 'run', 'undo', 'logs'].indexOf(args.command) < 0) {
    console.error('错误：未知子命令 ' + args.command + '（可用：scan、run、undo、logs）');
    return 1;
  }
  let cfg;
  try {
    cfg = loadConfig(args.config);
  } catch (e) {
    console.error('配置错误：' + e.message);
    return 1;
  }
  if (args.conflict) {
    if (['ask', 'rename', 'skip'].indexOf(args.conflict) < 0) {
      console.error('错误：--conflict 只能是 ask、rename 或 skip');
      return 1;
    }
    cfg.conflict_policy = args.conflict;
  }
  if (!args.target) {
    console.error('错误：该子命令需要一个目标目录参数。');
    return 1;
  }
  let rc;
  if (args.command === 'scan') rc = await cmdScan(args.target, cfg);
  else if (args.command === 'run') rc = await cmdRun(args.target, cfg, args);
  else if (args.command === 'undo') rc = await cmdUndo(args.target, cfg, args);
  else rc = cmdLogs(args.target, cfg);
  if (rl) rl.close();
  return rc;
}

main().then(function (rc) {
  process.exit(rc);
}).catch(function (e) {
  console.error('发生错误：' + (e && e.message ? e.message : e));
  process.exit(1);
});
