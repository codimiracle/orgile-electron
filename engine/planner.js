'use strict';
/**
 * 整理方案生成（F12）：扫描结果 → 项目到目标分类的移动计划，不移动任何文件。
 * - 支持手动覆盖分类（F9、F14）
 * - 检测目标同名冲突（F18、F19）
 * - 已在分类文件夹内的项目标记“已整理”并跳过（F20）
 * - 统计预计移动 / 跳过 / 冲突数量（F15）
 */

const fs = require('fs');
const path = require('path');
const { Classifier, TIER_MANUAL } = require('./classifier');
const { enabledCategories } = require('./config');

function normcase(p) {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

function refreshStats(plan) {
  plan.movedCount = plan.items.filter((p) => p.status === 'pending' && p.selected).length;
  plan.skippedCount = plan.items.filter((p) => p.status !== 'pending').length;
  plan.conflictCount = plan.items.filter((p) => p.status === 'pending' && p.conflict).length;
}

function buildPlan(scan, cfg, overrides) {
  overrides = overrides || {};
  const clf = new Classifier(cfg);
  const cats = {};
  const enabled = enabledCategories(cfg);
  for (const c of enabled) cats[c.id] = c;
  const catNamesLower = new Set(enabled.map((c) => c.name.toLowerCase()));

  const items = [];
  for (const si of scan.items) {
    const ov = overrides[si.path];
    let cl;
    let manual = false;
    if (ov && cats[ov]) {
      cl = { categoryId: ov, tier: TIER_MANUAL, reason: '手动指定' };
      manual = true;
    } else {
      cl = clf.classifyItem(si);
      if (!cats[cl.categoryId]) {
        cl = { categoryId: clf.fallbackId, tier: cl.tier, reason: cl.reason };
      }
    }
    const cat = cats[cl.categoryId] || cats[clf.fallbackId];
    const target = path.join(scan.targetDir, cat.name, si.name);
    // F20：项目已在分类文件夹内 → 已整理（等价于所选目录本身是分类文件夹）
    const itemParent = normcase(path.dirname(path.resolve(si.path)));
    let status;
    if (catNamesLower.has(path.basename(itemParent))) {
      status = 'already';
    } else if (normcase(path.resolve(target)) === normcase(path.resolve(si.path))) {
      status = 'already';
    } else {
      status = 'pending';
    }
    let conflict = false;
    if (status === 'pending') {
      try { conflict = fs.existsSync(target); } catch (e) { conflict = false; }
    }
    items.push({
      item: si,
      categoryId: cat.id,
      tier: cl.tier,
      reason: cl.reason,
      manual: manual,
      targetPath: target,
      conflict: conflict,
      status: status,
      selected: true,
    });
  }
  const plan = { targetDir: scan.targetDir, items: items, movedCount: 0, skippedCount: 0, conflictCount: 0 };
  refreshStats(plan);
  return plan;
}

module.exports = { buildPlan, refreshStats, normcase };
