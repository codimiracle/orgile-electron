'use strict';
/**
 * 日志与批次存储（F23、F24、F26、F27、N6、N7）。
 *
 * 目录结构（logDir 下）：
 *   batches/batch_<时间戳>.jsonl   逐条移动记录（JSON Lines，即时落盘）
 *   batches/batch_<时间戳>.json    批次摘要（正常结束时写入）
 *   logs/activity.csv              活动日志（时间,批次,操作,原路径,目标路径,结果,错误）
 *
 * 与 Python 版格式完全一致（字段名、状态枚举、CSV 列），两版批次数据互相兼容。
 * N6：只记录路径与操作结果，不记录文件内容。
 * N7：逐条记录即时写入 jsonl，异常退出后仍可依据批次记录撤销。
 */

const fs = require('fs');
const path = require('path');
const { appDataDir } = require('./paths');

const CSV_HEADER = ['时间', '批次', '操作', '原路径', '目标路径', '结果', '错误'];
const STATUS_LABEL = { ok: '成功', failed: '失败', skipped: '跳过', cancelled: '已取消' };
const KIND_LABEL = { move: '移动', undo: '撤销' };

function pad2(n) { return String(n).padStart(2, '0'); }

function nowText() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function stamp() {
  const d = new Date();
  return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' +
    pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

function csvField(v) {
  const s = v == null ? '' : String(v);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

class BatchWriter {
  constructor(store, batchId, kind, targetDir) {
    this.store = store;
    this.batchId = batchId;
    this.kind = kind;
    this.targetDir = targetDir;
    this.seq = 0;
    this.started = nowText();
    store.ensure();
    this.path = path.join(store.batchDir, batchId + '.jsonl');
    this.fh = fs.openSync(this.path, 'a');
  }

  record(src, dst, category, status, error) {
    this.seq++;
    const rec = {
      seq: this.seq,
      time: nowText(),
      batch: this.batchId,
      kind: this.kind,
      target_dir: this.targetDir,
      src: src,
      dst: dst,
      category: category,
      status: status,
      error: error == null ? null : error,
    };
    fs.writeSync(this.fh, JSON.stringify(rec) + '\n');
    this.store.appendCsvRow([
      rec.time, this.batchId, KIND_LABEL[this.kind] || this.kind,
      src, dst, STATUS_LABEL[status] || status, error == null ? '' : error,
    ]);
  }

  finish(summary, cancelled) {
    const data = {
      batch_id: this.batchId,
      kind: this.kind,
      target_dir: this.targetDir,
      started: this.started,
      finished: nowText(),
      cancelled: !!cancelled,
      summary: summary,
    };
    fs.writeFileSync(path.join(this.store.batchDir, this.batchId + '.json'),
      JSON.stringify(data, null, 2), 'utf8');
    try { fs.closeSync(this.fh); } catch (e) { /* ignore */ }
    this.fh = null;
  }
}

class LogStore {
  constructor(cfg, targetDir) {
    const loc = cfg.log_location || 'appdata';
    if (loc === 'target' && targetDir) {
      this.logDir = path.join(targetDir, '.orgile');
    } else {
      this.logDir = appDataDir();
    }
    this.batchDir = path.join(this.logDir, 'batches');
    this.csvPath = path.join(this.logDir, 'logs', 'activity.csv');
  }

  ensure() {
    fs.mkdirSync(this.batchDir, { recursive: true });
    fs.mkdirSync(path.dirname(this.csvPath), { recursive: true });
  }

  newBatchId(prefix) {
    prefix = prefix || 'batch';
    let bid = prefix + '_' + stamp();
    let n = 2;
    while (fs.existsSync(path.join(this.batchDir, bid + '.jsonl'))) {
      bid = prefix + '_' + stamp() + '_' + n;
      n++;
    }
    return bid;
  }

  appendCsvRow(row) {
    // 性能取舍：每条记录都 ensure()（两次 mkdirSync）。刻意保持「每条自足」——
    // 记录逐条即时落盘（N7），任何一条都不应因目录尚未创建或被外部删除而丢失；
    // mkdirSync 对已存在目录是廉价 no-op，批内记录量级（数十~数百条）下开销可忽略。
    this.ensure();
    const isNew = !fs.existsSync(this.csvPath);
    // 新文件先写表头；UTF-8 BOM（等效 utf-8-sig，Excel 打开中文不乱码）
    const parts = [];
    if (isNew) parts.push('\ufeff' + CSV_HEADER.map(csvField).join(','));
    parts.push(row.map(csvField).join(','));
    fs.appendFileSync(this.csvPath, parts.join('\n') + '\n', 'utf8');
  }

  batchWriter(batchId, kind, targetDir) {
    return new BatchWriter(this, batchId, kind, targetDir);
  }

  readRecords(batchId) {
    const p = path.join(this.batchDir, batchId + '.jsonl');
    const out = [];
    if (!fs.existsSync(p)) return out;
    const text = fs.readFileSync(p, 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { out.push(JSON.parse(t)); } catch (e) { /* 跳过损坏行 */ }
    }
    return out;
  }

  listBatches() {
    // 性能取舍：对每个批次全量读取 jsonl 以推导 kind/target_dir/各状态计数，而非只读
    // finish() 写的摘要 .json。原因是摘要仅在正常结束时写入——崩溃/取消（N7）的批次没有
    // 摘要，仍需从逐条记录还原；为统一路径并保证异常批次也可列出，这里统一读全量。
    // 批次数量级小（数十）、单条 jsonl 也小，开销可接受；若规模增大，可改为优先读摘要
    // .json、仅对缺失摘要的批次回退全量读取。
    this.ensure();
    const infos = [];
    let names;
    try { names = fs.readdirSync(this.batchDir); } catch (e) { return infos; }
    const files = names.filter((n) =>
      (n.startsWith('batch_') || n.startsWith('undo_')) && n.endsWith('.jsonl'));
    files.sort((a, b) => {
      let ma = 0, mb = 0;
      try { ma = fs.statSync(path.join(this.batchDir, a)).mtimeMs; } catch (e) {}
      try { mb = fs.statSync(path.join(this.batchDir, b)).mtimeMs; } catch (e) {}
      return mb - ma;
    });
    for (const n of files) {
      const batchId = n.slice(0, -'.jsonl'.length);
      const records = this.readRecords(batchId);
      let kind = '', targetDir = '', started = '';
      let moved = 0, skipped = 0, failed = 0;
      if (records.length > 0) {
        kind = records[0].kind || '';
        targetDir = records[0].target_dir || '';
        started = records[0].time || '';
        for (const r of records) {
          if (r.status === 'ok') moved++;
          else if (r.status === 'skipped') skipped++;
          else if (r.status === 'failed') failed++;
        }
      }
      const summaryPath = path.join(this.batchDir, batchId + '.json');
      const hasSummary = fs.existsSync(summaryPath);
      let finished = null;
      let cancelled = false;
      if (hasSummary) {
        try {
          const s = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
          finished = s.finished || null;
          cancelled = !!s.cancelled;
        } catch (e) { /* ignore */ }
      }
      infos.push({
        batchId: batchId,
        path: path.join(this.batchDir, n),
        kind: kind,
        kindLabel: KIND_LABEL[kind] || kind,
        targetDir: targetDir,
        started: started,
        finished: finished,
        moved: moved,
        skipped: skipped,
        failed: failed,
        cancelled: cancelled,
        hasSummary: hasSummary,
      });
    }
    return infos;
  }

  latestBatch() {
    const batches = this.listBatches();
    return batches.length > 0 ? batches[0] : null;
  }

  /** 删除超过保留天数的批次文件（F26）。返回删除数量。 */
  cleanupOld(days) {
    if (days == null || !(days > 0)) return 0;
    const cutoff = Date.now() - days * 86400 * 1000;
    let removed = 0;
    let names;
    try { names = fs.readdirSync(this.batchDir); } catch (e) { return 0; }
    for (const n of names) {
      if (!(n.startsWith('batch_') || n.startsWith('undo_'))) continue;
      if (!(n.endsWith('.jsonl') || n.endsWith('.json'))) continue;
      const p = path.join(this.batchDir, n);
      try {
        if (fs.statSync(p).mtimeMs < cutoff) {
          fs.unlinkSync(p);
          removed++;
        }
      } catch (e) { /* ignore */ }
    }
    return removed;
  }
}

module.exports = {
  LogStore,
  nowText,
  stamp,
  csvField,
  STATUS_LABEL,
  KIND_LABEL,
  CSV_HEADER,
};
