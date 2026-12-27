'use strict';
/**
 * 验收测试：需求说明书第 8 节 AC1-AC8（移植自 Python 版 tests/acceptance.py）。
 *
 * 直接驱动核心引擎（与 GUI/CLI 使用同一套代码路径）。
 * 运行：node tests/acceptance.js
 * 结果：控制台输出 + 生成 docs/验收测试记录.md
 *
 * 说明：沙箱/CI 环境无法设置 Windows 隐藏属性，AC6 的“隐藏文件”改用点号（.）开头
 * 名称规则验证（引擎两者均支持；Windows 属性查询可用时同样生效）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const { defaultConfig, saveConfig, loadConfig } = require('../engine/config');
const { scanDirectory } = require('../engine/scanner');
const { buildPlan } = require('../engine/planner');
const { Executor } = require('../engine/executor');
const { undoBatch } = require('../engine/undo');
const { LogStore, CSV_HEADER } = require('../engine/logstore');

const RESULTS = [];

function touch(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content == null ? 'X' : content);
  return p;
}

function readBytes(p) {
  return fs.readFileSync(p);
}

/** 一个独立的验收场景目录（含隔离的配置与日志）。 */
class Scenario {
  constructor(name) {
    this.name = name;
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_ac_'));
    this.dir = fs.realpathSync(this.tmp);
    this.cfgTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_accfg_'));
    this.cfgPath = path.join(this.cfgTmp, 'config.json');
    this.cfg = defaultConfig();
    this.cfg.log_location = 'target';
    saveConfig(this.cfg, this.cfgPath);
    this.log = new LogStore(this.cfg, this.dir);
  }

  p() {
    return path.join.apply(path, [this.dir].concat(Array.from(arguments)));
  }

  async scan() { return scanDirectory(this.dir, this.cfg); }

  async plan(overrides) { return buildPlan(await scanDirectory(this.dir, this.cfg), this.cfg, overrides); }

  async execute(plan, resolver, policy) {
    if (policy) this.cfg.conflict_policy = policy;
    const ex = new Executor(this.cfg, this.log, resolver);
    const sel = new Set();
    for (const p of plan.items) if (p.status === 'pending') sel.add(p.item.path);
    return ex.execute(plan, sel);
  }

  cleanup() {
    fs.rmSync(this.tmp, { recursive: true, force: true });
    fs.rmSync(this.cfgTmp, { recursive: true, force: true });
  }
}

function record(ac, title, ok, detail) {
  RESULTS.push({ ac: ac, title: title, ok: ok, detail: detail });
  console.log('[' + (ok ? '通过' : '失败') + '] ' + ac + ' ' + title);
  for (const line of String(detail).split('\n')) console.log('    ' + line);
}

// ================= AC1 =================

async function ac1() {
  const s = new Scenario('AC1');
  try {
    touch(s.p('电影.mp4'));
    touch(s.p('音乐会.mkv'));
    touch(s.p('歌曲.mp3'));
    touch(s.p('安装包.exe'));
    fs.mkdirSync(s.p('GameDemo'), { recursive: true });
    touch(s.p('GameDemo', 'UnityPlayer.dll'));
    touch(s.p('GameDemo', '内部视频.mp4')); // 子文件夹内部，不得出现在一级结果
    fs.mkdirSync(s.p('工具包'), { recursive: true });
    touch(s.p('工具包', 'setup.exe'));
    const scan = await s.scan();
    const plan = await s.plan();
    const names = new Set(scan.items.map((i) => i.name));
    const expected = new Set(['电影.mp4', '音乐会.mkv', '歌曲.mp3', '安装包.exe', 'GameDemo', '工具包']);
    let ok = names.size === expected.size &&
      Array.from(expected).every((n) => names.has(n)) && !names.has('内部视频.mp4');
    const by = {};
    for (const p of plan.items) by[p.item.name] = p;
    ok = ok && by['GameDemo'].categoryId === 'game';
    ok = ok && by['工具包'].categoryId === 'software';
    ok = ok && by['安装包.exe'].categoryId === 'software';
    record('AC1', '仅一级内容，不显示子文件夹内部文件', ok,
      '一级项目：' + Array.from(names).sort().join('、') + '\n' +
      'GameDemo→' + by['GameDemo'].categoryId + '，工具包→' + by['工具包'].categoryId +
      '，安装包.exe→' + by['安装包.exe'].categoryId);
  } finally { s.cleanup(); }
}

// ================= AC2 =================

async function ac2() {
  const s = new Scenario('AC2');
  try {
    touch(s.p('神秘文件.xyz'));
    const plan1 = await s.plan();
    const target = plan1.items.find((p) => p.item.name === '神秘文件.xyz');
    const before = target.categoryId;
    // 预览中手动改为“游戏”（F9），重建方案后执行
    const ov = {};
    ov[target.item.path] = 'game';
    const plan2 = await s.plan(ov);
    const target2 = plan2.items.find((p) => p.item.name === '神秘文件.xyz');
    await s.execute(plan2);
    const ok = before === 'other' && target2.categoryId === 'game' && target2.manual &&
      fs.existsSync(s.p('游戏', '神秘文件.xyz')) && !fs.existsSync(s.p('神秘文件.xyz'));
    record('AC2', '“其他”手动改为“游戏”后执行移动到游戏文件夹', ok,
      '自动分类：' + before + ' → 手动分类：' + target2.categoryId + '（manual=' + target2.manual + '）\n' +
      '执行后位于：游戏/神秘文件.xyz=' + fs.existsSync(s.p('游戏', '神秘文件.xyz')));
  } finally { s.cleanup(); }
}

// ================= AC3 =================

async function ac3() {
  const s = new Scenario('AC3');
  try {
    const defaultPolicy = s.cfg.conflict_policy;
    touch(s.p('视频', '旧片.mp4'), 'OLD');
    touch(s.p('旧片.mp4'), 'NEW');
    const asked = [];
    const askResolver = async function (item, dst) {
      asked.push(item.item.name);
      return 'skip'; // 模拟用户选择“不覆盖/跳过”
    };
    const plan = await s.plan();
    const res = await s.execute(plan, askResolver); // 默认策略 ask
    const contentKept = readBytes(s.p('视频', '旧片.mp4')).toString() === 'OLD';
    const topKept = fs.existsSync(s.p('旧片.mp4'));
    const okSkip = defaultPolicy === 'ask' && asked.length === 1 && asked[0] === '旧片.mp4' &&
      contentKept && topKept && res.skipped.length === 1 && res.moved.length === 0;
    // 再验证重命名策略：构造真实冲突，不覆盖且生成 _1
    touch(s.p('视频', '新片.mp4'), 'OLD2');
    touch(s.p('新片.mp4'), 'NEW2');
    const plan2 = await s.plan();
    await s.execute(plan2, null, 'rename');
    const renamedOk = fs.existsSync(s.p('视频', '新片_1.mp4')) &&
      readBytes(s.p('视频', '新片_1.mp4')).toString() === 'NEW2' &&
      readBytes(s.p('视频', '新片.mp4')).toString() === 'OLD2' &&
      readBytes(s.p('视频', '旧片.mp4')).toString() === 'OLD';
    const ok = okSkip && renamedOk;
    record('AC3', '同名冲突默认询问且不覆盖', ok,
      '默认策略=' + defaultPolicy + '；询问次数=' + asked.length + '；原文件内容未被覆盖=' + contentKept +
      '；跳过=' + res.skipped.length + '\n重命名策略：生成 新片_1.mp4=' + fs.existsSync(s.p('视频', '新片_1.mp4')) +
      '，旧文件未覆盖=' + renamedOk);
  } finally { s.cleanup(); }
}

// ================= AC4 =================

async function ac4() {
  const s = new Scenario('AC4');
  try {
    touch(s.p('电影.mp4'));
    touch(s.p('歌曲.mp3'));
    touch(s.p('资料.pdf'));
    const plan = await s.plan();
    const res = await s.execute(plan);
    const movedOk = res.moved.length === 3 && res.failed.length === 0;
    const batch = s.log.latestBatch();
    const urez = await undoBatch(s.log, s.cfg, batch);
    const restored = urez.restored.length === 3 && urez.failed.length === 0 &&
      fs.existsSync(s.p('电影.mp4')) && fs.existsSync(s.p('歌曲.mp3')) && fs.existsSync(s.p('资料.pdf'));
    record('AC4', '执行后撤销，所有成功移动项目恢复原位置', movedOk && restored,
      '执行移动 ' + res.moved.length + ' 项；撤销恢复 ' + urez.restored.length + ' 项；原位置文件齐全=' + restored);
  } finally { s.cleanup(); }
}

// ================= AC5 =================

async function ac5() {
  const s = new Scenario('AC5');
  try {
    fs.mkdirSync(s.p('视频'), { recursive: true });
    touch(s.p('视频', '旧片.mp4'), 'KEEP');
    touch(s.p('电影.mp4'));
    const scan = await s.scan();
    const names = new Set(scan.items.map((i) => i.name));
    const plan = await s.plan();
    await s.execute(plan);
    const ok = !names.has('视频') &&
      fs.statSync(s.p('视频')).isDirectory() &&
      readBytes(s.p('视频', '旧片.mp4')).toString() === 'KEEP' &&
      fs.existsSync(s.p('视频', '电影.mp4')) &&
      !fs.existsSync(s.p('其他', '视频'));
    record('AC5', '已存在的“视频”分类文件夹不会被再次扫描并移动到“其他”', ok,
      '扫描结果包含“视频”=' + names.has('视频') + '；执行后 视频 文件夹仍在原位，旧内容未变，新视频合并进入');
  } finally { s.cleanup(); }
}

// ================= AC6 =================

async function ac6() {
  const s = new Scenario('AC6');
  try {
    touch(s.p('可见.mp4'));
    touch(s.p('.隐藏点.mp4'));
    touch(s.p('.点文件.mp4'));
    const scan1 = await s.scan();
    const names1 = new Set(scan1.items.map((i) => i.name));
    const okDefault = !names1.has('.隐藏点.mp4') && !names1.has('.点文件.mp4') &&
      names1.has('可见.mp4') && scan1.skippedHidden === 2;
    s.cfg.scan.skip_hidden = false;
    saveConfig(s.cfg, s.cfgPath);
    s.cfg = loadConfig(s.cfgPath);
    const scan2 = await s.scan();
    const names2 = new Set(scan2.items.map((i) => i.name));
    const okOff = names2.has('.隐藏点.mp4') && names2.has('.点文件.mp4');
    record('AC6', '隐藏文件默认跳过；关闭跳过选项后参与扫描', okDefault && okOff,
      '默认：跳过 ' + scan1.skippedHidden + ' 个隐藏文件（点号规则）；关闭跳过后扫描到 ' +
      Array.from(names2).sort().join('、'));
  } finally { s.cleanup(); }
}

// ================= AC7 =================

async function ac7() {
  const s = new Scenario('AC7');
  try {
    touch(s.p('电影.mp4'));
    touch(s.p('视频'), 'I-am-a-file'); // 分类文件夹位置被同名文件占用 → 该分类必失败
    touch(s.p('歌曲.mp3'));
    const plan = await s.plan();
    const res = await s.execute(plan);
    const failedMap = {};
    for (const f of res.failed) failedMap[f.path] = f.error;
    const ok = res.moved.length === 1 &&
      fs.existsSync(s.p('音乐', '歌曲.mp3')) &&
      res.failed.length === 1 &&
      String(failedMap[s.p('电影.mp4')] || '').indexOf('无法创建分类文件夹') >= 0 &&
      fs.existsSync(s.p('电影.mp4'));
    record('AC7', '移动失败项目列出原因，其他项目继续完成', ok,
      '成功移动：' + res.moved.length + ' 项；失败：' + Object.keys(failedMap).join('、') + ' —— ' +
      Object.values(failedMap).join('；'));
  } finally { s.cleanup(); }
}

// ================= AC8 =================

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

async function ac8() {
  const s = new Scenario('AC8');
  try {
    touch(s.p('电影.mp4'));
    touch(s.p('歌曲.mp3'));
    const plan = await s.plan();
    const res = await s.execute(plan);
    const batchId = res.batchId;
    let text = fs.readFileSync(s.log.csvPath, 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = text.split(/\r?\n/).filter((l) => l.trim() !== '').map(parseCsvLine);
    const headerOk = JSON.stringify(rows[0]) === JSON.stringify(CSV_HEADER);
    const bodyOk = rows.length >= 3;
    const fieldsOk = rows.slice(1).every((r) => r[0] && r[1] === batchId && r[3] && r[4] && r[5]);
    const records = s.log.readRecords(batchId);
    const jsonlOk = records.length === 2 && records.every((r) =>
      r.batch === batchId && r.src && r.dst && r.time && r.status === 'ok');
    const ok = headerOk && bodyOk && fieldsOk && jsonlOk;
    record('AC8', '日志包含批次、原路径、目标路径、结果、时间', ok,
      'CSV 表头正确=' + headerOk + '，' + (rows.length - 1) + ' 条记录字段齐全=' + fieldsOk +
      '；JSONL ' + records.length + ' 条记录字段齐全=' + jsonlOk);
  } finally { s.cleanup(); }
}

// ================= 附加：N2 性能参考 =================

async function perfNote() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_perf_'));
  const dir = fs.realpathSync(tmp);
  try {
    const n = 2000;
    for (let i = 0; i < n; i++) {
      touch(path.join(dir, 'f' + String(i).padStart(4, '0') + '.dat'));
    }
    const t0 = Date.now();
    await scanDirectory(dir, defaultConfig());
    return { elapsed: (Date.now() - t0) / 1000, n: n };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function writeRecord(perf) {
  const docs = path.join(__dirname, '..', 'docs');
  fs.mkdirSync(docs, { recursive: true });
  const outPath = path.join(docs, '验收测试记录.md');
  const allOk = RESULTS.every((r) => r.ok);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const now = new Date();
  const pad2 = (x) => String(x).padStart(2, '0');
  const timeText = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + ' ' +
    pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ':' + pad2(now.getSeconds());
  const lines = [];
  lines.push('# 验收测试记录（Electron 版）');
  lines.push('');
  lines.push('- 产品：一级目录自动整理工具（Orgile）Electron 版 v' + pkg.version);
  lines.push('- 测试时间：' + timeText);
  lines.push('- 测试环境：Node ' + process.version + ' / ' + require('os').type() + ' ' + require('os').release());
  lines.push('- 执行方式：node tests\\acceptance.js（直接驱动核心引擎，与 GUI/CLI 同一代码路径）');
  lines.push('- 总体结果：**' + (allOk ? '全部通过' : '存在失败项') + '**');
  lines.push('');
  lines.push('| 编号 | 验收用例 | 结果 | 说明 |');
  lines.push('|---|---|---|---|');
  for (const r of RESULTS) {
    const brief = String(r.detail).split('\n')[0];
    lines.push('| ' + r.ac + ' | ' + r.title + ' | ' + (r.ok ? '✅ 通过' : '❌ 失败') + ' | ' + brief + ' |');
  }
  lines.push('');
  lines.push('## 补充说明');
  lines.push('');
  lines.push('- 单元测试：node tests\\engine.test.js（44 项，覆盖分类/扫描/规划/执行/冲突/撤销/日志/配置/识别规则）。');
  lines.push('- GUI 冒烟测试：electron . --smoke（窗口加载、preload/IPC 往返、渲染层 DOM、扫描视图与设置页截图，结果见 docs\\smoke-result.json）。');
  lines.push('- 性能参考（N2）：' + perf.n + ' 个一级项目扫描耗时 ' + perf.elapsed.toFixed(3) + ' 秒（要求 10,000 项 10 秒内）。');
  lines.push('- 隐藏属性说明：本环境无法设置 Windows 隐藏属性，AC6 以点号开头名称规则验证（引擎两种规则均支持，属性查询可用时同样生效）。');
  lines.push('- 识别规则（folder_rules）为 Electron 版新增能力：默认可编辑规则 + 同名干配对规则（{stem}.exe + {stem}_Data → 游戏），可在设置页管理；Python 版暂未同步。');
  lines.push('- 所有验收场景均使用临时目录与隔离配置，不影响真实数据。');
  lines.push('');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  console.log('\n验收测试记录已写入：' + outPath);
  return allOk;
}

async function main() {
  await ac1();
  await ac2();
  await ac3();
  await ac4();
  await ac5();
  await ac6();
  await ac7();
  await ac8();
  const perf = await perfNote();
  const ok = writeRecord(perf);
  return ok ? 0 : 1;
}

main().then(function (rc) {
  process.exit(rc);
}).catch(function (e) {
  console.error('发生错误：' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
