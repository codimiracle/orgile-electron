'use strict';
/** 配置加载、校验、持久化（F10、F28、F29、F30），与 Python 版 orgile/config.py 一致。 */

const fs = require('fs');
const path = require('path');
const { DEFAULT_CONFIG, defaultFolderRules } = require('./defaults');
const { appDataDir } = require('./paths');

class ConfigError extends Error {}

const ILLEGAL_NAME_RE = /[<>:"/\\|?*]/;

/** 规范化识别规则（folder_rules）：缺失时补默认；逐项校验类型/模式/目标分类。 */
function normalizeFolderRules(cfg) {
  if (!Array.isArray(cfg.folder_rules)) {
    cfg.folder_rules = defaultFolderRules();
    return;
  }
  const catIds = new Set(cfg.categories.map((c) => c.id));
  const out = [];
  for (let i = 0; i < cfg.folder_rules.length; i++) {
    const r = cfg.folder_rules[i];
    const no = i + 1;
    if (!r || typeof r !== 'object') throw new ConfigError('识别规则 ' + no + ' 必须是对象');
    const type = String(r.type == null ? '' : r.type).trim();
    if (type !== 'glob' && type !== 'pair') {
      throw new ConfigError('识别规则 ' + no + ' 的类型必须是 glob 或 pair');
    }
    const category = String(r.category == null ? '' : r.category).trim();
    if (!catIds.has(category)) {
      throw new ConfigError('识别规则 ' + no + ' 的目标分类不存在：' + (category || '（空）'));
    }
    const rule = { type: type, category: category, enabled: r.enabled === undefined ? true : Boolean(r.enabled) };
    if (type === 'glob') {
      const pattern = String(r.pattern == null ? '' : r.pattern).trim();
      if (!pattern) throw new ConfigError('识别规则 ' + no + ' 的 glob 模式不能为空');
      if (pattern.indexOf('{stem}') >= 0) {
        throw new ConfigError('识别规则 ' + no + ' 的 glob 模式不能包含 {stem}（同名配对请使用 pair 规则）');
      }
      rule.pattern = pattern;
    } else {
      const exe = String(r.exe == null ? '' : r.exe).trim();
      const sibling = String(r.sibling == null ? '' : r.sibling).trim();
      if (!exe) throw new ConfigError('识别规则 ' + no + ' 的 pair exe 模式不能为空');
      if (exe.indexOf('{stem}') < 0) {
        throw new ConfigError('识别规则 ' + no + ' 的 pair exe 模式必须包含 {stem} 占位符');
      }
      if (!sibling) throw new ConfigError('识别规则 ' + no + ' 的 pair 兄弟项模式不能为空');
      rule.exe = exe;
      rule.sibling = sibling;
    }
    if (r.note != null && r.note !== '') rule.note = String(r.note);
    out.push(rule);
  }
  cfg.folder_rules = out;
}

function defaultConfigPath() {
  return path.join(appDataDir(), 'config.json');
}

function defaultConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

function validate(cfg) {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    throw new ConfigError('配置根必须是对象');
  }
  const cats = cfg.categories;
  if (!Array.isArray(cats) || cats.length === 0) {
    throw new ConfigError('categories 必须是非空列表');
  }
  const seenIds = new Set();
  const seenNames = new Set();
  for (const c of cats) {
    if (!c || typeof c !== 'object') throw new ConfigError('分类条目必须是对象');
    const cid = String(c.id == null ? '' : c.id).trim();
    const name = String(c.name == null ? '' : c.name).trim();
    if (!cid) throw new ConfigError('分类 id 不能为空');
    if (!name) throw new ConfigError('分类 ' + cid + ' 的名称（文件夹名）不能为空');
    if (ILLEGAL_NAME_RE.test(name)) {
      throw new ConfigError('分类 ' + cid + ' 的名称包含非法字符：' + name);
    }
    if (seenIds.has(cid)) throw new ConfigError('分类 id 重复：' + cid);
    if (seenNames.has(name.toLowerCase())) {
      throw new ConfigError('分类文件夹名称重复：' + name);
    }
    seenIds.add(cid);
    seenNames.add(name.toLowerCase());
    if (!Array.isArray(c.extensions) || c.extensions.some((x) => typeof x !== 'string')) {
      throw new ConfigError('分类 ' + cid + ' 的 extensions 必须是字符串列表');
    }
    if (!Array.isArray(c.keywords) || c.keywords.some((x) => typeof x !== 'string')) {
      throw new ConfigError('分类 ' + cid + ' 的 keywords 必须是字符串列表');
    }
    c.id = cid;
    c.name = name;
    c.extensions = c.extensions.map((x) => x.trim().toLowerCase().replace(/^\.+/, '')).filter(Boolean);
    c.keywords = c.keywords.map((x) => x.trim()).filter(Boolean);
    if (c.enabled === undefined) c.enabled = true;
    c.enabled = Boolean(c.enabled);
  }
  normalizeFolderRules(cfg);
  if (!cfg.scan || typeof cfg.scan !== 'object') {
    cfg.scan = {};
  }
  if (cfg.scan.skip_hidden === undefined) cfg.scan.skip_hidden = true;
  if (!Array.isArray(cfg.scan.excluded_names)) {
    cfg.scan.excluded_names = DEFAULT_CONFIG.scan.excluded_names.slice();
  }
  cfg.scan.excluded_names = cfg.scan.excluded_names.map(String);
  if (!['ask', 'rename', 'skip'].includes(cfg.conflict_policy)) cfg.conflict_policy = 'ask';
  const days = parseInt(cfg.log_retention_days, 10);
  cfg.log_retention_days = Number.isFinite(days) ? days : 30;
  if (!['appdata', 'target'].includes(cfg.log_location)) cfg.log_location = 'appdata';
  cfg.auto_execute = Boolean(cfg.auto_execute);
  cfg.config_version = DEFAULT_CONFIG.config_version;
  return cfg;
}

function loadConfig(cfgPath) {
  cfgPath = cfgPath || defaultConfigPath();
  const cfg = defaultConfig();
  if (fs.existsSync(cfgPath)) {
    let user;
    try {
      user = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    } catch (e) {
      throw new ConfigError('配置文件无法读取（' + cfgPath + '）：' + e.message);
    }
    if (!user || typeof user !== 'object' || Array.isArray(user)) {
      throw new ConfigError('配置文件格式错误（' + cfgPath + '）');
    }
    for (const [k, v] of Object.entries(user)) {
      if (k !== 'categories') cfg[k] = v;
    }
    if (Array.isArray(user.categories) && user.categories.length > 0) {
      cfg.categories = user.categories;
    }
  }
  return validate(cfg);
}

function saveConfig(cfg, cfgPath) {
  validate(cfg);
  cfgPath = cfgPath || defaultConfigPath();
  const parent = path.dirname(cfgPath);
  if (parent) fs.mkdirSync(parent, { recursive: true });
  const tmp = cfgPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, cfgPath);
}

function resetConfig(cfgPath) {
  const cfg = defaultConfig();
  saveConfig(cfg, cfgPath);
  return cfg;
}

// ---------- 分类辅助 ----------

function enabledCategories(cfg) {
  return cfg.categories.filter((c) => c.enabled !== false);
}

function categoryById(cfg, cid) {
  for (const c of cfg.categories) if (c.id === cid) return c;
  return null;
}

function excludedFolderNames(cfg) {
  const names = new Set(enabledCategories(cfg).map((c) => c.name.toLowerCase()));
  for (const x of cfg.scan.excluded_names) names.add(String(x).toLowerCase());
  return names;
}

module.exports = {
  ConfigError,
  defaultConfig,
  defaultConfigPath,
  defaultFolderRules,
  normalizeFolderRules,
  loadConfig,
  saveConfig,
  resetConfig,
  validate,
  enabledCategories,
  categoryById,
  excludedFolderNames,
};
