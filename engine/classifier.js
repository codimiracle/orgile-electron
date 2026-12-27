'use strict';
/**
 * 分类引擎：文件按扩展名，文件夹按识别规则（F7、F8、F11）。
 * 分类优先级（F11）：手动(1) > 游戏关键词/识别规则(2) > 软件特征(3) > 扩展名(4) > 其他(5)。
 * 对文件夹的探测是只读的：仅列出其直接子项名称用于判断，不进入内部整理。
 *
 * 文件夹特征来自配置 folder_rules 识别规则（可管理：增删改/启停/恢复默认，F8 扩展）：
 * - glob 规则：任一直接子项名称匹配 glob（* 通配、不区分大小写）→ 目标分类；
 * - pair 规则：exe 模式（含 {stem} 占位符）命中的文件捕获词干，
 *   兄弟项模式（可含 {stem}）须命中另一子项 → 目标分类。
 *   例：{stem}.exe + {stem}_Data → Unity 游戏。
 */

const fs = require('fs');
const { DEFAULT_FOLDER_RULES, SOFTWARE_FILE_EXTS } = require('./defaults');
const { enabledCategories } = require('./config');

const TIER_MANUAL = 1;
const TIER_GAME = 2;
const TIER_SOFTWARE = 3;
const TIER_EXTENSION = 4;
const TIER_OTHER = 5;

/** 转义正则元字符（保留 * 作为通配符；$ 放在字符类末尾避免歧义）。 */
function escapeRegMeta(s) {
  return s.replace(/[.+^{}()|[\]\\$]/g, function (m) { return '\\' + m; });
}

/** 将仅含 * 通配符的简单 glob 转为正则（其余字符按字面量处理）。 */
function globToRegex(glob) {
  return new RegExp('^' + escapeRegMeta(glob).replace(/\*/g, '.*') + '$', 'i');
}

/** 将含 {stem} 的模式转为带一个捕获组的正则（{stem} → 贪婪捕获 (.*)，* 仍为通配符）。 */
function stemPatternToRegex(p) {
  const esc = String(p).split('{stem}').map(function (seg) { return escapeRegMeta(seg); });
  return new RegExp('^' + esc.join('(.*)') + '$', 'i');
}

class Classifier {
  constructor(cfg) {
    this.categories = enabledCategories(cfg);
    this.byId = {};
    for (const c of this.categories) this.byId[c.id] = c;
    this.extMap = new Map();
    for (const c of this.categories) {
      for (const e of c.extensions) {
        if (!this.extMap.has(e)) this.extMap.set(e, c.id);
      }
    }
    this.gameCat = this.byId.game || null;
    this.gameId = this.gameCat ? this.gameCat.id : null;
    this.softwareId = this.byId.software ? this.byId.software.id : null;
    this.fallbackId = this.byId.other ? 'other' : this.categories[this.categories.length - 1].id;
    this.keywords = {};
    for (const c of this.categories) {
      this.keywords[c.id] = c.keywords.map((k) => k.toLowerCase()).filter(Boolean);
    }
    // 识别规则（folder_rules）：预编译；跳过停用规则与目标分类未启用的规则
    const rawRules = Array.isArray(cfg.folder_rules) ? cfg.folder_rules : DEFAULT_FOLDER_RULES;
    this.folderRules = [];
    for (const r of rawRules) {
      if (!r || r.enabled === false) continue;
      const cid = String(r.category == null ? '' : r.category);
      if (!this.byId[cid]) continue; // 目标分类不存在或未启用
      if (r.type === 'glob') {
        const pattern = String(r.pattern == null ? '' : r.pattern);
        if (!pattern) continue;
        this.folderRules.push({ kind: 'glob', re: globToRegex(pattern), category: cid });
      } else if (r.type === 'pair') {
        const exe = String(r.exe == null ? '' : r.exe);
        const sibling = String(r.sibling == null ? '' : r.sibling);
        if (!exe || exe.indexOf('{stem}') < 0 || !sibling) continue;
        this.folderRules.push({ kind: 'pair', exeRe: stemPatternToRegex(exe), sibling: sibling, category: cid });
      }
    }
    this.softExts = new Set(SOFTWARE_FILE_EXTS);
    this.nonGame = this.categories.filter((c) => c.id !== this.gameId);
  }

  static extOf(name) {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  }

  /** 只读探测文件夹直接子项（最多 limit 项）；失败返回空数组。 */
  peekDir(p, limit) {
    if (limit === undefined) limit = 500;
    const out = [];
    let ents;
    try {
      ents = fs.readdirSync(p, { withFileTypes: true });
    } catch (e) {
      return out;
    }
    const n = Math.min(ents.length, limit);
    for (let i = 0; i < n; i++) {
      let isDir = false;
      try { isDir = ents[i].isDirectory(); } catch (e) { isDir = false; }
      out.push([ents[i].name, isDir]);
    }
    return out;
  }

  classifyFile(name) {
    const ext = Classifier.extOf(name);
    if (ext && this.extMap.has(ext)) {
      return { categoryId: this.extMap.get(ext), tier: TIER_EXTENSION, reason: '扩展名 .' + ext };
    }
    return { categoryId: this.fallbackId, tier: TIER_OTHER, reason: '无匹配扩展名' };
  }

  classifyFolder(p, name) {
    const lname = name.toLowerCase();
    // 1) 游戏名称关键词（F11：游戏关键词优先于软件特征）
    if (this.gameId) {
      for (const kw of this.keywords[this.gameId]) {
        if (kw && lname.includes(kw)) {
          return { categoryId: this.gameId, tier: TIER_GAME, reason: '名称含关键词“' + kw + '”' };
        }
      }
    }
    const children = this.peekDir(p);
    // 2) 识别规则（folder_rules，F8 扩展）：glob 特征与同名配对特征（F11：游戏优先）
    const ruleHit = this.matchFolderRules(children);
    if (ruleHit) return ruleHit;
    // 3) 游戏可执行文件：子项 *.exe 且名称含 game/游戏
    if (this.gameId) {
      for (const pair of children) {
        const n = pair[0];
        const isDir = pair[1];
        if (!isDir && n.toLowerCase().endsWith('.exe')) {
          const stem = n.slice(0, n.length - 4).toLowerCase();
          if (stem.includes('game') || stem.includes('游戏')) {
            return { categoryId: this.gameId, tier: TIER_GAME, reason: '含游戏可执行文件“' + n + '”' };
          }
        }
      }
    }
    // 4) 其他分类的名称关键词（含软件分类的关键词）
    for (const c of this.nonGame) {
      for (const kw of this.keywords[c.id]) {
        if (kw && lname.includes(kw)) {
          return { categoryId: c.id, tier: TIER_SOFTWARE, reason: '名称含关键词“' + kw + '”' };
        }
      }
    }
    // 5) 软件特征文件（可执行文件 / 安装包 / 快捷方式）
    if (this.softwareId) {
      for (const pair of children) {
        const n = pair[0];
        const isDir = pair[1];
        if (!isDir) {
          const e = Classifier.extOf(n);
          if (this.softExts.has(e)) {
            const kindMap = { exe: '可执行文件', msi: '安装包', lnk: '快捷方式' };
            const kind = kindMap[e] || '特征文件';
            return { categoryId: this.softwareId, tier: TIER_SOFTWARE, reason: '含' + kind + '“' + n + '”' };
          }
        }
      }
    }
    return { categoryId: this.fallbackId, tier: TIER_OTHER, reason: '无法判断' };
  }

  /** 求值识别规则（只读）：命中返回分类结果，未命中返回 null。 */
  matchFolderRules(children) {
    for (const rule of this.folderRules) {
      if (rule.kind === 'glob') {
        for (const pair of children) {
          if (rule.re.test(pair[0])) {
            return this.ruleHit(rule, '含特征文件“' + pair[0] + '”');
          }
        }
      } else {
        // pair：exe 锚（必须是文件）捕获词干，兄弟项（文件或目录）须命中兄弟模式
        for (let i = 0; i < children.length; i++) {
          const ex = children[i];
          if (ex[1]) continue; // exe 锚必须是文件
          const m = rule.exeRe.exec(ex[0]);
          if (!m) continue;
          const stem = m[1];
          if (!stem) continue;
          const sibRe = globToRegex(rule.sibling.split('{stem}').join(stem));
          for (let j = 0; j < children.length; j++) {
            if (j === i) continue; // exe 自身不算自己的兄弟项
            if (sibRe.test(children[j][0])) {
              return this.ruleHit(rule, '配对特征“' + ex[0] + '”+“' + children[j][0] + '”');
            }
          }
        }
      }
    }
    return null;
  }

  /** 识别规则命中的分类结果：目标分类为游戏 → 游戏层（F11），否则软件层。 */
  ruleHit(rule, reason) {
    const tier = rule.category === this.gameId ? TIER_GAME : TIER_SOFTWARE;
    return { categoryId: rule.category, tier: tier, reason: reason };
  }

  classifyItem(item) {
    if (item.isDir) return this.classifyFolder(item.path, item.name);
    return this.classifyFile(item.name);
  }
}

module.exports = {
  Classifier,
  TIER_MANUAL, TIER_GAME, TIER_SOFTWARE, TIER_EXTENSION, TIER_OTHER,
  globToRegex,
  stemPatternToRegex,
};
