'use strict';
/**
 * 核心引擎单元测试（node:test）：分类、扫描、规划、执行、冲突、撤销、日志、配置、识别规则。
 * 移植自 Python 版 tests/test_engine.py（38 项），另加 folder_rules 识别规则测试（6 项），共 44 项。
 * 说明：沙箱无法设置 Windows 隐藏属性，隐藏测试改用点号（.）开头名称规则（扫描器两者均支持）。
 * 运行：node --test tests/
 */

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { defaultConfig, loadConfig, saveConfig, validate, ConfigError, defaultFolderRules } = require('../engine/config');
const { scanDirectory } = require('../engine/scanner');
const { Classifier, TIER_EXTENSION, TIER_GAME, TIER_OTHER, TIER_SOFTWARE } = require('../engine/classifier');
const { buildPlan } = require('../engine/planner');
const { Executor, findFreeTarget } = require('../engine/executor');
const { undoBatch } = require('../engine/undo');
const { LogStore, CSV_HEADER } = require('../engine/logstore');

// ---------- 辅助 ----------

function touch(p, content) {
  fs.writeFileSync(p, content == null ? 'x' : content);
  return p;
}

function mkDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

function readText(p) {
  let t = fs.readFileSync(p, 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1); // 去除 UTF-8 BOM
  return t;
}

/** 解析单行 CSV（处理引号与双写引号）。 */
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

function readCsvRows(p) {
  return readText(p).split(/\r?\n/).filter((l) => l.trim() !== '').map(parseCsvLine);
}

/** 创建隔离测试环境：临时目录 + 临时配置 + LogStore（日志写入测试目录下 .orgile）。 */
function makeEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_t_'));
  const dir = fs.realpathSync(tmp);
  const cfgTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_cfg_'));
  const cfgPath = path.join(cfgTmp, 'config.json');
  const cfg = defaultConfig();
  cfg.log_location = 'target'; // 日志写入测试目录下的 .orgile，隔离真实环境
  saveConfig(cfg, cfgPath);
  const log = new LogStore(cfg, dir);
  return {
    dir: dir, cfg: cfg, cfgPath: cfgPath, cfgTmp: cfgTmp, log: log,
    cleanup: function () {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(cfgTmp, { recursive: true, force: true });
    },
    scan: function () { return scanDirectory(dir, cfg); },
    plan: function (overrides) { return scanDirectory(dir, cfg).then((res) => buildPlan(res, cfg, overrides)); },
  };
}

function pathsByName(plan) {
  const m = {};
  for (const p of plan.items) m[p.item.name] = p;
  return m;
}

function pendingPaths(plan) {
  const s = new Set();
  for (const p of plan.items) if (p.status === 'pending') s.add(p.item.path);
  return s;
}

// ---------- 文件分类 ----------

describe('文件分类', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('默认扩展名映射', () => {
    const clf = new Classifier(env.cfg);
    const cases = {
      'a.mp4': 'video', 'b.MKV': 'video', 'c.avi': 'video', 'd.mov': 'video',
      'song.mp3': 'music', 'x.flac': 'music', 'y.wav': 'music', 'z.aac': 'music',
      'pic.jpg': 'image', 'q.png': 'image', 'r.gif': 'image',
      'doc.pdf': 'document', 'e.docx': 'document', 'f.txt': 'document',
      'pack.zip': 'archive', 'g.rar': 'archive', 'h.7z': 'archive',
      'setup.exe': 'software', 'inst.msi': 'software',
      'unknown.xyz': 'other', 'noext': 'other',
    };
    for (const name of Object.keys(cases)) {
      const got = clf.classifyFile(name);
      assert.strictEqual(got.categoryId, cases[name],
        name + ' 应归入 ' + cases[name] + '，实际 ' + got.categoryId);
    }
  });

  test('扩展名层级', () => {
    const clf = new Classifier(env.cfg);
    assert.strictEqual(clf.classifyFile('a.mp4').tier, TIER_EXTENSION);
    assert.strictEqual(clf.classifyFile('a.xyz').tier, TIER_OTHER);
  });
});

// ---------- 文件夹分类 ----------

describe('文件夹分类', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  function mk(name, files, dirs) {
    const d = path.join(env.dir, name);
    fs.mkdirSync(d, { recursive: true });
    for (const f of files || []) touch(path.join(d, f));
    for (const s of dirs || []) fs.mkdirSync(path.join(d, s), { recursive: true });
    return d;
  }
  function clf() { return new Classifier(env.cfg); }

  test('Unity 文件夹 → 游戏', () => {
    const d = mk('GameDemo', ['UnityPlayer.dll'], ['MyGame_Data']);
    const got = clf().classifyFolder(d, 'GameDemo');
    assert.strictEqual(got.categoryId, 'game');
    assert.strictEqual(got.tier, TIER_GAME);
  });

  test('名称含游戏关键词 → 游戏', () => {
    const d = mk('我的游戏合集');
    assert.strictEqual(clf().classifyFolder(d, '我的游戏合集').categoryId, 'game');
  });

  test('含 game.exe → 游戏', () => {
    const d = mk('SomeGame', ['game.exe']);
    assert.strictEqual(clf().classifyFolder(d, 'SomeGame').categoryId, 'game');
  });

  test('含 setup.exe → 软件', () => {
    const d = mk('Tools', ['setup.exe']);
    const got = clf().classifyFolder(d, 'Tools');
    assert.strictEqual(got.categoryId, 'software');
    assert.strictEqual(got.tier, TIER_SOFTWARE);
  });

  test('含快捷方式 → 软件', () => {
    const d = mk('快捷', ['记事本.lnk']);
    assert.strictEqual(clf().classifyFolder(d, '快捷').categoryId, 'software');
  });

  test('游戏特征优先于软件特征（F11）', () => {
    const d = mk('Mixed', ['UnityPlayer.dll', 'Photoshop.exe']);
    assert.strictEqual(clf().classifyFolder(d, 'Mixed').categoryId, 'game');
  });

  test('空文件夹 → 其他', () => {
    const d = mk('EmptyFolder');
    const got = clf().classifyFolder(d, 'EmptyFolder');
    assert.strictEqual(got.categoryId, 'other');
    assert.strictEqual(got.tier, TIER_OTHER);
  });

  test('名称含照片关键词 → 图片', () => {
    const d = mk('照片备份');
    assert.strictEqual(clf().classifyFolder(d, '照片备份').categoryId, 'image');
  });

  test('不可读文件夹 → 其他（不抛异常）', () => {
    const got = clf().classifyFolder(path.join(env.dir, '不存在'), '不存在');
    assert.strictEqual(got.categoryId, 'other');
  });
});

// ---------- 扫描 ----------

describe('扫描', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('仅一级目录与排除规则', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, 'b.txt'));
    const inner = mkDir(path.join(env.dir, 'GameDemo'));
    touch(path.join(inner, 'hidden_inside.mp4')); // 不得出现在结果中
    mkDir(path.join(env.dir, '视频'));            // 分类文件夹自身（AC5）
    mkDir(path.join(env.dir, '.orgile'));         // 内置排除目录
    const res = await env.scan();
    const names = new Set(res.items.map((i) => i.name));
    assert.ok(names.has('a.mp4'));
    assert.ok(names.has('GameDemo'));
    assert.ok(!names.has('视频'));
    assert.ok(!names.has('.orgile'));
    assert.ok(!names.has('hidden_inside.mp4'));
    assert.strictEqual(res.items.length, 3); // a.mp4、b.txt、GameDemo
  });

  test('默认跳过隐藏项（点号文件）', async () => {
    touch(path.join(env.dir, 'visible.mp4'));
    touch(path.join(env.dir, '.secret.mp4'));
    const res = await env.scan();
    const names = new Set(res.items.map((i) => i.name));
    assert.ok(names.has('visible.mp4'));
    assert.ok(!names.has('.secret.mp4'));
    assert.strictEqual(res.skippedHidden, 1);
  });

  test('skip_hidden=false 时包含隐藏项', async () => {
    env.cfg.scan.skip_hidden = false;
    touch(path.join(env.dir, '.secret.mp4'));
    const res = await env.scan();
    const names = new Set(res.items.map((i) => i.name));
    assert.ok(names.has('.secret.mp4'));
    const item = res.items.find((i) => i.name === '.secret.mp4');
    assert.strictEqual(item.hidden, true);
  });

  test('目录不存在时报错', async () => {
    const res = await scanDirectory(path.join(env.dir, '不存在'), env.cfg);
    assert.ok(res.errors.length > 0);
  });
});

// ---------- 规划 ----------

describe('规划', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('目标路径与统计', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, 'b.xyz'));
    mkDir(path.join(env.dir, '视频'));
    touch(path.join(env.dir, '视频', '旧视频.mp4'), 'old');
    touch(path.join(env.dir, '旧视频.mp4'), 'new'); // 与分类文件夹内同名 → 冲突
    const plan = await env.plan();
    const by = pathsByName(plan);
    assert.strictEqual(by['a.mp4'].categoryId, 'video');
    assert.strictEqual(by['a.mp4'].targetPath, path.join(env.dir, '视频', 'a.mp4'));
    assert.strictEqual(by['b.xyz'].categoryId, 'other');
    assert.strictEqual(by['旧视频.mp4'].conflict, true);
    assert.strictEqual(plan.conflictCount, 1);
    // a.mp4、b.xyz、旧视频.mp4（冲突但仍计入待移动）
    assert.strictEqual(plan.movedCount, 3);
  });

  test('已在分类文件夹内 → 已整理（F20）', async () => {
    const d = mkDir(path.join(env.dir, '音乐'));
    touch(path.join(d, 'song.mp3'));
    const res = await scanDirectory(d, env.cfg);
    const plan = buildPlan(res, env.cfg);
    for (const p of plan.items) assert.strictEqual(p.status, 'already');
    assert.strictEqual(plan.movedCount, 0);
  });

  test('手动覆盖分类', async () => {
    touch(path.join(env.dir, 'b.xyz'));
    const p2 = path.join(env.dir, 'b.xyz');
    const plan = await env.plan((function () { const o = {}; o[p2] = 'game'; return o; })());
    const item = plan.items.find((x) => x.item.name === 'b.xyz');
    assert.strictEqual(item.categoryId, 'game');
    assert.strictEqual(item.manual, true);
    assert.strictEqual(item.targetPath, path.join(env.dir, '游戏', 'b.xyz'));
  });

  test('生成方案不移动任何文件（F12）', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    await env.plan();
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
    assert.ok(!fs.existsSync(path.join(env.dir, '视频')));
  });
});

// ---------- 执行 ----------

describe('执行', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('基本移动与批次日志', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, 'song.mp3'));
    touch(path.join(env.dir, 'pack.zip'));
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    assert.strictEqual(result.moved.length, 3);
    assert.strictEqual(result.failed.length, 0);
    assert.ok(fs.existsSync(path.join(env.dir, '视频', 'a.mp4')));
    assert.ok(fs.existsSync(path.join(env.dir, '音乐', 'song.mp3')));
    assert.ok(fs.existsSync(path.join(env.dir, '压缩包', 'pack.zip')));
    assert.ok(!fs.existsSync(path.join(env.dir, 'a.mp4')));
    // 批次记录（F23）
    const records = env.log.readRecords(result.batchId);
    assert.strictEqual(records.length, 3);
    for (const r of records) {
      assert.strictEqual(r.status, 'ok');
      assert.ok(r.src && r.dst && r.time);
    }
  });

  test('rename 策略：冲突不覆盖（F18/F19）', async () => {
    mkDir(path.join(env.dir, '视频'));
    touch(path.join(env.dir, '视频', 'a.mp4'), 'OLD');
    touch(path.join(env.dir, 'a.mp4'), 'NEW');
    env.cfg.conflict_policy = 'rename';
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    assert.strictEqual(result.moved.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(env.dir, '视频', 'a.mp4'), 'utf8'), 'OLD');
    assert.strictEqual(fs.readFileSync(path.join(env.dir, '视频', 'a_1.mp4'), 'utf8'), 'NEW');
  });

  test('skip 策略：冲突跳过', async () => {
    mkDir(path.join(env.dir, '视频'));
    touch(path.join(env.dir, '视频', 'a.mp4'), 'OLD');
    touch(path.join(env.dir, 'a.mp4'), 'NEW');
    env.cfg.conflict_policy = 'skip';
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    assert.strictEqual(result.moved.length, 0);
    assert.strictEqual(result.skipped.length, 1);
    assert.strictEqual(fs.readFileSync(path.join(env.dir, '视频', 'a.mp4'), 'utf8'), 'OLD');
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
  });

  test('ask 策略：resolver 选择重命名', async () => {
    mkDir(path.join(env.dir, '视频'));
    touch(path.join(env.dir, '视频', 'a.mp4'), 'OLD');
    touch(path.join(env.dir, 'a.mp4'), 'NEW');
    const calls = [];
    const resolver = async function (item, dst) { calls.push(item.item.name); return 'rename'; };
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log, resolver);
    const result = await executor.execute(plan, pendingPaths(plan));
    assert.deepStrictEqual(calls, ['a.mp4']);
    assert.strictEqual(result.moved.length, 1);
    assert.ok(fs.existsSync(path.join(env.dir, '视频', 'a_1.mp4')));
  });

  test('失败隔离（AC7）', async () => {
    // 分类文件夹位置被同名文件占用 → 该分类项目失败，其余继续
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, '视频'), 'I am a file'); // “视频”作为文件存在
    touch(path.join(env.dir, 'b.mp3'));
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    assert.strictEqual(result.moved.length, 1); // b.mp3 成功
    assert.ok(fs.existsSync(path.join(env.dir, '音乐', 'b.mp3')));
    assert.strictEqual(result.failed.length, 1); // a.mp4 失败并有原因
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
    assert.ok(result.failed[0].path.endsWith('a.mp4'));
    assert.ok(result.failed[0].error.indexOf('无法创建分类文件夹') >= 0);
  });

  test('取消后停止剩余项目', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, 'b.mp3'));
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan), null, function () { return true; });
    assert.strictEqual(result.cancelled, true);
    assert.strictEqual(result.moved.length, 0);
    // 所有项目仍在原位
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
    assert.ok(fs.existsSync(path.join(env.dir, 'b.mp3')));
  });

  test('findFreeTarget 生成不冲突文件名', async () => {
    mkDir(path.join(env.dir, '视频'));
    touch(path.join(env.dir, '视频', 'a.mp4'));
    touch(path.join(env.dir, '视频', 'a_1.mp4'));
    const got = await findFreeTarget(path.join(env.dir, '视频', 'a.mp4'), false);
    assert.strictEqual(path.basename(got), 'a_2.mp4');
  });
});

// ---------- 撤销 ----------

describe('撤销', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  async function executeTwo() {
    touch(path.join(env.dir, 'a.mp4'));
    touch(path.join(env.dir, 'song.mp3'));
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    return executor.execute(plan, pendingPaths(plan));
  }

  test('撤销恢复全部（F24）', async () => {
    await executeTwo();
    const batch = env.log.latestBatch();
    const urez = await undoBatch(env.log, env.cfg, batch);
    assert.strictEqual(urez.restored.length, 2);
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
    assert.ok(fs.existsSync(path.join(env.dir, 'song.mp3')));
    assert.ok(!fs.existsSync(path.join(env.dir, '视频', 'a.mp4')));
  });

  test('撤销冲突：跳过（F25）', async () => {
    await executeTwo();
    touch(path.join(env.dir, 'a.mp4'), 'NEW'); // 原位置被占用
    env.cfg.conflict_policy = 'skip';
    const batch = env.log.latestBatch();
    const urez = await undoBatch(env.log, env.cfg, batch);
    assert.strictEqual(urez.restored.length, 1); // song.mp3 恢复
    assert.strictEqual(urez.skipped.length, 1);  // a.mp4 跳过
    assert.ok(fs.existsSync(path.join(env.dir, '视频', 'a.mp4')));
    assert.strictEqual(fs.readFileSync(path.join(env.dir, 'a.mp4'), 'utf8'), 'NEW'); // 未覆盖
  });

  test('撤销冲突：重命名', async () => {
    await executeTwo();
    touch(path.join(env.dir, 'a.mp4'), 'NEW');
    env.cfg.conflict_policy = 'rename';
    const batch = env.log.latestBatch();
    const urez = await undoBatch(env.log, env.cfg, batch);
    assert.strictEqual(urez.restored.length, 2);
    assert.ok(fs.existsSync(path.join(env.dir, 'a.mp4')));
    assert.ok(fs.existsSync(path.join(env.dir, 'a_1.mp4')));
  });

  test('异常退出后仍可依据 jsonl 撤销（N7）', async () => {
    const res = await executeTwo();
    const summary = path.join(env.log.batchDir, res.batchId + '.json');
    if (fs.existsSync(summary)) fs.unlinkSync(summary); // 模拟异常退出（无摘要）
    const batch = env.log.latestBatch();
    assert.strictEqual(batch.hasSummary, false);
    const urez = await undoBatch(env.log, env.cfg, batch);
    assert.strictEqual(urez.restored.length, 2);
  });
});

// ---------- 日志存储 ----------

describe('日志存储', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('CSV 与 jsonl 字段（AC8）', async () => {
    touch(path.join(env.dir, 'a.mp4'));
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    const rows = readCsvRows(env.log.csvPath);
    assert.deepStrictEqual(rows[0], CSV_HEADER);
    assert.ok(rows.length >= 2);
    const row = rows[1];
    assert.strictEqual(row[1], result.batchId);      // 批次
    assert.ok(row[3].endsWith('a.mp4'));             // 原路径
    assert.ok(row[4].indexOf('视频') >= 0);          // 目标路径
    assert.strictEqual(row[5], '成功');              // 结果
    assert.ok(row[0]);                               // 时间
    const records = env.log.readRecords(result.batchId);
    const r = records[0];
    for (const key of ['seq', 'time', 'batch', 'kind', 'src', 'dst', 'category', 'status']) {
      assert.ok(key in r, '记录缺少字段：' + key);
    }
  });

  test('保留天数清理（F26）', () => {
    env.log.ensure();
    const old = path.join(env.log.batchDir, 'batch_20000101_000000.jsonl');
    touch(old);
    const keep = path.join(env.log.batchDir, 'batch_29990101_000000.jsonl');
    touch(keep);
    const past = new Date(Date.now() - 40 * 86400 * 1000);
    fs.utimesSync(old, past, past);
    const removed = env.log.cleanupOld(30);
    assert.strictEqual(removed, 1);
    assert.ok(!fs.existsSync(old));
    assert.ok(fs.existsSync(keep));
  });

  test('日志不记录文件内容（N6）', async () => {
    touch(path.join(env.dir, 'a.mp4'), 'SECRET-CONTENT-MARKER');
    const plan = await env.plan();
    const executor = new Executor(env.cfg, env.log);
    const result = await executor.execute(plan, pendingPaths(plan));
    const text = readText(env.log.csvPath);
    assert.ok(text.indexOf('SECRET-CONTENT-MARKER') < 0);
    for (const rec of env.log.readRecords(result.batchId)) {
      assert.ok(JSON.stringify(rec).indexOf('SECRET-CONTENT-MARKER') < 0);
    }
  });
});

// ---------- 配置 ----------

describe('配置', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  test('保存/加载往返', () => {
    env.cfg.conflict_policy = 'rename';
    env.cfg.categories[2].extensions.push('xyz');
    saveConfig(env.cfg, env.cfgPath);
    const loaded = loadConfig(env.cfgPath);
    assert.strictEqual(loaded.conflict_policy, 'rename');
    assert.ok(loaded.categories[2].extensions.indexOf('xyz') >= 0);
  });

  test('分类名非法字符拒绝', () => {
    env.cfg.categories[0].name = '软/件';
    assert.throws(function () { saveConfig(env.cfg, env.cfgPath); }, ConfigError);
  });

  test('分类名重复拒绝', () => {
    env.cfg.categories[1].name = '软件';
    assert.throws(function () { saveConfig(env.cfg, env.cfgPath); }, ConfigError);
  });

  test('配置文件不存在时返回默认', () => {
    const cfg = loadConfig(path.join(env.cfgTmp, '不存在.json'));
    assert.strictEqual(cfg.categories.length, 8);
  });
});

// ---------- 识别规则（folder_rules，新需求） ----------

describe('识别规则（folder_rules）', () => {
  let env;
  beforeEach(() => { env = makeEnv(); });
  afterEach(() => { env.cleanup(); });

  function mkIn(name, files, dirs) {
    const d = path.join(env.dir, name);
    fs.mkdirSync(d, { recursive: true });
    for (const f of files || []) touch(path.join(d, f));
    for (const s of dirs || []) fs.mkdirSync(path.join(d, s), { recursive: true });
    return d;
  }

  test('配对规则：同名 exe + _Data 目录 → 游戏', () => {
    env.cfg.folder_rules = [{ type: 'pair', exe: '{stem}.exe', sibling: '{stem}_Data', category: 'game', enabled: true }];
    const clf = new Classifier(env.cfg);
    const got = clf.classifyFolder(mkIn('Indie', ['Cool.exe'], ['Cool_Data']), 'Indie');
    assert.strictEqual(got.categoryId, 'game');
    assert.strictEqual(got.tier, TIER_GAME);
    assert.ok(got.reason.indexOf('配对特征') >= 0);
    // 缺配对项 → 不命中（exe 单独在 → 软件；目录单独在 → 其他）
    assert.notStrictEqual(clf.classifyFolder(mkIn('Solo', ['Cool.exe'], []), 'Solo').categoryId, 'game');
    assert.notStrictEqual(clf.classifyFolder(mkIn('DataOnly', [], ['Cool_Data']), 'DataOnly').categoryId, 'game');
  });

  test('配对规则：exe + 固定兄弟文件', () => {
    env.cfg.folder_rules = [{ type: 'pair', exe: '{stem}.exe', sibling: 'UnityPlayer.dll', category: 'game', enabled: true }];
    const clf = new Classifier(env.cfg);
    const got = clf.classifyFolder(mkIn('DemoP', ['Cool.exe', 'UnityPlayer.dll'], []), 'DemoP');
    assert.strictEqual(got.categoryId, 'game');
    assert.strictEqual(got.tier, TIER_GAME);
  });

  test('清空或停用规则后不生效', () => {
    env.cfg.folder_rules = [];
    let got = new Classifier(env.cfg).classifyFolder(mkIn('DemoX', ['UnityPlayer.dll'], []), 'DemoX');
    assert.notStrictEqual(got.categoryId, 'game');
    env.cfg.folder_rules = [{ type: 'glob', pattern: 'unityplayer.dll', category: 'game', enabled: false }];
    got = new Classifier(env.cfg).classifyFolder(mkIn('DemoY', ['UnityPlayer.dll'], []), 'DemoY');
    assert.notStrictEqual(got.categoryId, 'game');
  });

  test('自定义 glob 规则可指向其他分类', () => {
    env.cfg.folder_rules = [{ type: 'glob', pattern: '*.dat_pack', category: 'image', enabled: true }];
    const got = new Classifier(env.cfg).classifyFolder(mkIn('Packs', ['assets.dat_pack'], []), 'Packs');
    assert.strictEqual(got.categoryId, 'image');
  });

  test('规则持久化往返与默认补齐', () => {
    env.cfg.folder_rules = [{ type: 'pair', exe: '{stem}.exe', sibling: '{stem}_Data', category: 'game', enabled: true, note: 'Unity' }];
    saveConfig(env.cfg, env.cfgPath);
    const loaded = loadConfig(env.cfgPath);
    assert.strictEqual(loaded.folder_rules.length, 1);
    assert.strictEqual(loaded.folder_rules[0].exe, '{stem}.exe');
    assert.strictEqual(loaded.folder_rules[0].sibling, '{stem}_Data');
    assert.strictEqual(loaded.folder_rules[0].note, 'Unity');
    // 旧配置缺少 folder_rules → 校验时补齐默认
    delete env.cfg.folder_rules;
    const c = validate(env.cfg);
    assert.deepStrictEqual(c.folder_rules, defaultFolderRules());
  });

  test('非法规则拒绝', () => {
    const bad = [
      [{ type: 'pair', exe: 'no_stem.exe', sibling: 'x', category: 'game' }],
      [{ type: 'glob', pattern: 'x{stem}', category: 'game' }],
      [{ type: 'glob', pattern: 'x', category: 'nonexist' }],
      [{ type: 'triple', pattern: 'x', category: 'game' }],
      [{ type: 'glob', pattern: '', category: 'game' }],
    ];
    for (const rules of bad) {
      env.cfg.folder_rules = rules;
      assert.throws(function () { validate(env.cfg); }, ConfigError);
    }
  });
});

// ---------- 性能 ----------

describe('性能', () => {
  test('扫描 2000 个一级项目（N2）', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgile_perf_'));
    const dir = fs.realpathSync(tmp);
    try {
      for (let i = 0; i < 2000; i++) {
        touch(path.join(dir, 'f' + String(i).padStart(4, '0') + '.dat'));
      }
      const cfg = defaultConfig();
      const t0 = Date.now();
      const res = await scanDirectory(dir, cfg);
      const elapsed = (Date.now() - t0) / 1000;
      assert.strictEqual(res.items.length, 2000);
      assert.ok(elapsed < 10, '扫描 2000 项耗时 ' + elapsed.toFixed(2) + 's');
      console.log('    [性能] 2000 项扫描耗时 ' + elapsed.toFixed(3) + 's');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
