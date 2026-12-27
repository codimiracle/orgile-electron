'use strict';
/**
 * 撤销（F24、F25、N7）：按批次记录的反向映射将项目移回原位置。
 * - 逆序撤销，保持名称不变；
 * - 原位置被占用时不覆盖，按策略重命名或跳过（F25）；
 * - 原父目录缺失时自动重建；
 * - 撤销本身也生成批次记录（kind=undo），并写入活动日志。
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { findFreeTarget, moveItem, pathExists, sanitizeConflictChoice } = require('./executor');

class UndoResult {
  constructor(batchId) {
    this.batchId = batchId;
    this.restored = [];
    this.skipped = [];
    this.failed = [];
    this.cancelled = false;
    this.summary = {};
  }
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
}

/**
 * resolver(dstPath) => Promise<'rename'|'skip'|'abort'>，仅在 ask 策略且冲突时调用。
 */
async function undoBatch(logstore, cfg, batch, resolver, progressCb, isCancelled) {
  const records = logstore.readRecords(batch.batchId);
  const moves = records.filter((r) => r.kind === 'move' && r.status === 'ok');
  moves.reverse();
  const result = new UndoResult(logstore.newBatchId('undo'));
  const writer = logstore.batchWriter(result.batchId, 'undo', batch.targetDir);
  const policy = cfg.conflict_policy || 'ask';
  const total = moves.length;

  const notify = async (done, name, status) => {
    if (!progressCb) return;
    try { await progressCb(done, total, name, status); } catch (e) { /* ignore */ }
  };

  for (let idx = 0; idx < moves.length; idx++) {
    const rec = moves[idx];
    if (isCancelled && isCancelled()) {
      result.cancelled = true;
      for (const q of moves.slice(idx)) {
        writer.record(q.src, q.dst, q.category || '', 'cancelled', '撤销已取消');
        result.skipped.push(q.src);
      }
      break;
    }
    const dst = rec.dst;
    let src = rec.src;
    const category = rec.category || '';
    const name = path.basename(dst);

    if (!pathExists(dst)) {
      const err = '目标文件已不存在（可能被移动或删除），无法恢复';
      writer.record(src, dst, category, 'failed', err);
      result.failed.push({ path: dst, error: err });
      await notify(idx + 1, name, '失败');
      continue;
    }

    if (pathExists(src)) {
      // F25：撤销冲突不覆盖
      let action = null;
      if (policy === 'rename') action = 'rename';
      else if (policy === 'skip') action = 'skip';
      else {
        action = resolver ? await resolver(dst) : 'skip';
        action = sanitizeConflictChoice(action);
      }
      if (action === 'abort') {
        result.cancelled = true;
        for (const q of moves.slice(idx)) {
          writer.record(q.src, q.dst, q.category || '', 'cancelled', '用户在冲突处理时取消');
          result.skipped.push(q.src);
        }
        break;
      }
      if (action === 'skip') {
        writer.record(src, dst, category, 'skipped', '原位置已被占用，按策略跳过');
        result.skipped.push(src);
        await notify(idx + 1, name, '跳过');
        continue;
      }
      src = await findFreeTarget(src, isDirectory(dst));
    }

    const parent = path.dirname(src);
    let moveError = null;
    try {
      if (parent && !pathExists(parent)) {
        await fsp.mkdir(parent, { recursive: true });
      }
      if (pathExists(src)) throw new Error('原位置仍被占用：' + src);
      await moveItem(dst, src);
    } catch (e) {
      moveError = e;
    }
    if (moveError) {
      const err = '撤销失败：' + moveError.message;
      writer.record(src, dst, category, 'failed', err);
      result.failed.push({ path: dst, error: err });
      await notify(idx + 1, name, '失败');
    } else {
      writer.record(src, dst, category, 'ok');
      result.restored.push(src);
      await notify(idx + 1, name, '已恢复');
    }
  }

  result.summary = {
    restored: result.restored.length,
    skipped: result.skipped.length,
    failed: result.failed.length,
  };
  writer.finish(result.summary, result.cancelled);
  const days = Number(cfg.log_retention_days);
  if (Number.isFinite(days)) {
    try { logstore.cleanupOld(days); } catch (e) { /* ignore */ }
  }
  return result;
}

module.exports = { undoBatch, UndoResult };
