'use strict';
/**
 * 整理执行（F16-F22）：创建分类文件夹、移动项目、冲突处理、失败隔离、进度与取消。
 *
 * 安全约束（业务规则 3）：任何情况下不静默删除、不覆盖已有文件。
 * 移动前严格检查目标路径不存在；同名冲突按策略处理（询问/重命名/跳过）。
 * 同盘移动使用 rename（Windows 下目标存在会直接报错，绝不覆盖）；
 * 跨盘移动使用 复制（目标存在即报错）+ 删除源，与“移动”语义一致。
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { enabledCategories } = require('./config');

function splitDrive(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return abs.slice(0, 2).toLowerCase();
  return '/';
}

function sameDrive(a, b) {
  return splitDrive(a) === splitDrive(b);
}

function pathExists(p) {
  try { fs.statSync(p); return true; } catch (e) { return false; }
}

/** 冲突处理选项清洗：仅接受 rename/skip/abort，其余一律按 skip（安全默认，F19）。 */
function sanitizeConflictChoice(choice) {
  return ['rename', 'skip', 'abort'].indexOf(choice) >= 0 ? choice : 'skip';
}

/** 生成不冲突的目标路径：追加 _1、_2 …（F19 自动重命名）。 */
async function findFreeTarget(dst, isDir) {
  const root = path.dirname(dst);
  const name = path.basename(dst);
  let stem, ext;
  if (isDir) {
    stem = name; ext = '';
  } else {
    const i = name.lastIndexOf('.');
    if (i > 0) { stem = name.slice(0, i); ext = name.slice(i); }
    else { stem = name; ext = ''; }
  }
  for (let i = 1; i < 100000; i++) {
    const cand = path.join(root, stem + '_' + i + ext);
    if (!pathExists(cand)) return cand;
  }
  throw new Error('无法生成不冲突的文件名：' + dst);
}

/** 移动（要求 dst 不存在）。 */
async function moveItem(src, dst) {
  if (pathExists(dst)) throw new Error('目标已存在：' + dst);
  if (sameDrive(src, dst)) {
    await fsp.rename(src, dst);
  } else {
    await fsp.cp(src, dst, {
      recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true,
    });
    await fsp.rm(src, { recursive: true, force: true, maxRetries: 3 });
  }
}

class ExecResult {
  constructor(batchId) {
    this.batchId = batchId;
    this.moved = [];
    this.skipped = [];
    this.failed = [];
    this.cancelled = false;
    this.summary = {};
  }
}

/**
 * resolver(planItem, dst) => Promise<'rename'|'skip'|'abort'>
 * 仅在冲突策略为 ask 且发生冲突时调用。
 */
class Executor {
  constructor(cfg, logstore, resolver) {
    this.cfg = cfg;
    this.log = logstore;
    this.resolver = resolver || null;
  }

  async execute(plan, selected, progressCb, isCancelled) {
    const targets = plan.items.filter((p) => p.status === 'pending' && selected.has(p.item.path));
    const total = targets.length;
    const batchId = this.log.newBatchId('batch');
    const writer = this.log.batchWriter(batchId, 'move', plan.targetDir);
    const result = new ExecResult(batchId);

    const notify = async (done, item, status) => {
      if (!progressCb) return;
      try { await progressCb(done, total, item.item.name, status); } catch (e) { /* ignore */ }
    };

    // 1) 创建缺失的分类文件夹（F17）；已存在则合并使用
    const needed = new Map();
    for (const p of targets) {
      if (!needed.has(p.categoryId)) needed.set(p.categoryId, path.dirname(p.targetPath));
    }
    const catErrors = new Map();
    const catNames = {};
    for (const c of enabledCategories(this.cfg)) catNames[c.id] = c.name;
    for (const entry of needed) {
      const cid = entry[0], d = entry[1];
      try {
        await fsp.mkdir(d, { recursive: true });
      } catch (e) {
        catErrors.set(cid, '无法创建分类文件夹“' + (catNames[cid] || cid) + '”：' + e.message);
      }
    }

    // 2) 跨盘移动前的磁盘空间检查（N4）
    const cross = targets.filter((p) => !sameDrive(p.item.path, p.targetPath));
    if (cross.length > 0) {
      try {
        let need = 0;
        for (const p of cross) need += p.item.size || 0;
        const st = fs.statfsSync(plan.targetDir);
        const free = Number(st.bavail) * Number(st.bsize);
        if (free > 0 && need > free) {
          const err = '磁盘空间不足：约需 ' + (need / 1048576).toFixed(1) + ' MB，可用 ' +
            (free / 1048576).toFixed(1) + ' MB（文件夹大小未计入估算）';
          for (const p of targets) {
            result.failed.push({ path: p.item.path, error: err });
            writer.record(p.item.path, p.targetPath, p.categoryId, 'failed', err);
          }
          result.summary = { moved: 0, skipped: 0, failed: targets.length };
          writer.finish(result.summary, false);
          return result;
        }
      } catch (e) { /* 无法判断时继续执行 */ }
    }

    // 3) 逐项移动（F21：失败不影响其他项目）
    const policy = this.cfg.conflict_policy || 'ask';
    for (let idx = 0; idx < targets.length; idx++) {
      const p = targets[idx];
      if (isCancelled && isCancelled()) {
        result.cancelled = true;
        for (const q of targets.slice(idx)) {
          writer.record(q.item.path, q.targetPath, q.categoryId, 'cancelled', '执行已取消');
          result.skipped.push(q.item.path);
        }
        break;
      }
      const done = idx + 1;
      const src = p.item.path;
      let dst = p.targetPath;

      if (catErrors.has(p.categoryId)) {
        const err = catErrors.get(p.categoryId);
        writer.record(src, dst, p.categoryId, 'failed', err);
        result.failed.push({ path: src, error: err });
        await notify(done, p, '失败');
        continue;
      }

      // 冲突处理（F18、F19）：目标存在同名项时默认不覆盖
      if (pathExists(dst)) {
        let action = null;
        if (policy === 'rename') action = 'rename';
        else if (policy === 'skip') action = 'skip';
        else {
          action = this.resolver ? await this.resolver(p, dst) : 'skip';
          action = sanitizeConflictChoice(action);
        }
        if (action === 'abort') {
          result.cancelled = true;
          for (const q of targets.slice(idx)) {
            writer.record(q.item.path, q.targetPath, q.categoryId, 'cancelled', '用户在冲突处理时取消');
            result.skipped.push(q.item.path);
          }
          break;
        }
        if (action === 'skip') {
          writer.record(src, dst, p.categoryId, 'skipped', '目标已存在同名项，按策略跳过');
          result.skipped.push(src);
          await notify(done, p, '跳过');
          continue;
        }
        dst = await findFreeTarget(dst, p.item.isDir);
        p.targetPath = dst;
      }

      let okMove = false;
      try {
        await moveItem(src, dst);
        okMove = true;
      } catch (e) {
        const err = '移动失败：' + e.message;
        writer.record(src, dst, p.categoryId, 'failed', err);
        result.failed.push({ path: src, error: err });
        await notify(done, p, '失败');
      }
      if (okMove) {
        writer.record(src, dst, p.categoryId, 'ok');
        result.moved.push(src);
        await notify(done, p, '已移动');
      }
    }

    result.summary = {
      moved: result.moved.length,
      skipped: result.skipped.length,
      failed: result.failed.length,
    };
    writer.finish(result.summary, result.cancelled);
    // 日志保留清理（F26）
    const days = Number(this.cfg.log_retention_days);
    if (Number.isFinite(days)) {
      try { this.log.cleanupOld(days); } catch (e) { /* ignore */ }
    }
    return result;
  }
}

module.exports = { Executor, ExecResult, findFreeTarget, moveItem, sameDrive, pathExists, sanitizeConflictChoice };
