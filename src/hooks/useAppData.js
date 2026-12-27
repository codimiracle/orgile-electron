import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AUTO_VALUE } from '../lib/constants';

// ---------- 顶层 DATA 容器 ----------
// 分层原则（渲染层架构约定）：
// - 本文件只维护全局共用 DATA（扫描/计划/配置/设置草稿/批次/弹窗）与其变更回调；
// - 交互 State（设置页标签切换、改分类弹窗的瞬态选择等）不是全局 DATA，
//   由拥有该交互面的组件本地持有（SettingsPage 的 tab、ChangeCategoryDialog 的 pick）；
// - 组件（pages/ 与 components/）只消费 dataCtx 中的状态与回调，不自建数据副本。
// dataCtx 每次渲染重建（与拆分前 ctxValue 行为一致），不做引用缓存以免过期闭包。

export function useAppData() {
  // ---------- 全局 DATA ----------
  const [cfg, setCfg] = useState(null);
  const [configPath, setConfigPath] = useState('');
  const [lastDir, setLastDir] = useState('');
  const [scan, setScan] = useState(null);
  const [plan, setPlan] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [unchecked, setUnchecked] = useState(function () { return new Set(); });
  const [jobRunning, setJobRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [jobText, setJobText] = useState('就绪');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  // 路由：'/'=首页扫描预览，'/settings'=设置整页（HashRouter，兼容 file://）
  const navigate = useNavigate();
  const location = useLocation();

  // 设置草稿与日志数据（设置页/日志弹窗消费；均为 DATA，非交互 State）
  const [draft, setDraft] = useState(null);
  const [saveError, setSaveError] = useState('');
  const [batches, setBatches] = useState(null);
  const [batchesError, setBatchesError] = useState('');
  const [logsInfo, setLogsInfo] = useState(null);

  const lastDirRef = useRef('');
  const overridesRef = useRef({});
  lastDirRef.current = lastDir;
  overridesRef.current = overrides;

  // ---------- 派生 DATA ----------

  const pendingItems = useMemo(function () {
    return plan ? plan.items.filter(function (p) { return p.status === 'pending'; }) : [];
  }, [plan]);

  const selectedPaths = useMemo(function () {
    return pendingItems
      .filter(function (p) { return !unchecked.has(p.path); })
      .map(function (p) { return p.path; });
  }, [pendingItems, unchecked]);

  const groups = useMemo(function () {
    if (!plan || !cfg) return [];
    const order = cfg.categories.map(function (c) { return c.id; });
    const byCat = new Map();
    for (const it of plan.items) {
      if (!byCat.has(it.categoryId)) byCat.set(it.categoryId, []);
      byCat.get(it.categoryId).push(it);
    }
    return Array.from(byCat.keys())
      .sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); })
      .map(function (cid) {
        const cat = cfg.categories.find(function (c) { return c.id === cid; });
        return { cid: cid, name: cat ? cat.name : cid, list: byCat.get(cid) };
      });
  }, [plan, cfg]);

  const allChecked = pendingItems.length > 0 && selectedPaths.length === pendingItems.length;
  const someChecked = selectedPaths.length > 0 && !allChecked;
  const conflictN = plan
    ? pendingItems.filter(function (p) { return p.conflict && !unchecked.has(p.path); }).length
    : 0;
  const showJobbar = jobRunning || progress !== null;
  const pct = progress && progress.total > 0 ? Math.round((progress.done * 100) / progress.total) : 0;

  // ---------- 回调：扫描与规划 ----------

  function togglePaths(paths, on) {
    setUnchecked(function (prev) {
      const next = new Set(prev);
      for (const p of paths) {
        if (on) next.delete(p);
        else next.add(p);
      }
      return next;
    });
  }

  const doScan = useCallback(async function (dir) {
    setBusy(true);
    try {
      const r = await window.orgile.scan(dir);
      setLastDir(dir);
      setScan(r.scan);
      setPlan(r.plan);
      setCfg(r.config);
      setOverrides({});
      setUnchecked(new Set());
      const pend = r.plan.items.filter(function (p) { return p.status === 'pending'; });
      if (r.config.auto_execute && pend.length > 0) setModal({ kind: 'execute-confirm' });
    } catch (e) {
      setModal({ kind: 'error', title: '扫描失败', message: (e && e.message) || String(e) });
    } finally {
      setBusy(false);
    }
  }, []);

  async function replan() {
    try {
      const p = await window.orgile.replan(overridesRef.current);
      setPlan(p);
    } catch (e) {
      setModal({ kind: 'error', title: '重新规划失败', message: (e && e.message) || String(e) });
    }
  }

  async function pickDir() {
    try {
      const dir = await window.orgile.pickDir();
      if (dir) await doScan(dir);
    } catch (e) {
      setModal({ kind: 'error', title: '选择目录失败', message: (e && e.message) || String(e) });
    }
  }

  // ---------- 回调：执行 ----------

  function confirmExecute() {
    if (selectedPaths.length === 0) {
      setModal({ kind: 'error', title: '无法执行', message: '请勾选至少一个待移动项目。' });
      return;
    }
    setModal({ kind: 'execute-confirm' });
  }

  async function runExecute(sel) {
    setJobRunning(true);
    setJobText('正在执行…');
    setProgress({ done: 0, total: 0 });
    try {
      const result = await window.orgile.execute({ overrides: overridesRef.current, selected: sel });
      setModal({ kind: 'job-result', result: result, isMove: true });
    } catch (e) {
      setModal({ kind: 'error', title: '执行失败', message: (e && e.message) || String(e) });
    } finally {
      setJobRunning(false);
    }
    if (lastDirRef.current) await doScan(lastDirRef.current);
  }

  async function cancelJob() {
    try {
      await window.orgile.cancel();
      setJobText('正在取消…');
    } catch (e) { /* 忽略 */ }
  }

  // ---------- 回调：设置（草稿 DATA 的编辑与 IPC） ----------

  function openSettings() {
    if (!cfg) return;
    setDraft(JSON.parse(JSON.stringify(cfg)));
    setSaveError('');
    setModal(null);
    // 标签等交互 State 不在此复位：SettingsPage 卸载重挂时本地 State 天然回到默认
    navigate('/settings');
  }

  function closeSettings() {
    setModal(null);
    navigate('/');
  }

  async function saveSettings() {
    if (!draft) return;
    try {
      const normalized = await window.orgile.saveConfig(draft);
      setCfg(normalized);
      setModal(null);
      navigate('/');
      if (lastDirRef.current) await doScan(lastDirRef.current);
    } catch (e) {
      setSaveError('保存失败：' + ((e && e.message) || String(e)));
    }
  }

  async function resetAll() {
    try {
      const next = await window.orgile.resetConfig();
      setCfg(next);
      setDraft(JSON.parse(JSON.stringify(next)));
      setSaveError('');
      setModal(null);
      if (lastDirRef.current) await doScan(lastDirRef.current);
    } catch (e) {
      setModal({ kind: 'error', title: '恢复失败', message: (e && e.message) || String(e) });
    }
  }

  function draftPatch(patch) {
    setDraft(function (d) { return d ? Object.assign({}, d, patch) : d; });
  }

  function patchCategory(idx, patch) {
    setDraft(function (d) {
      if (!d) return d;
      const categories = d.categories.slice();
      categories[idx] = Object.assign({}, categories[idx], patch);
      return Object.assign({}, d, { categories: categories });
    });
  }

  function patchRule(idx, patch) {
    setDraft(function (d) {
      if (!d) return d;
      const rules = (d.folder_rules || []).slice();
      rules[idx] = Object.assign({}, rules[idx], patch);
      return Object.assign({}, d, { folder_rules: rules });
    });
  }

  function setRuleType(idx, type) {
    setDraft(function (d) {
      if (!d) return d;
      const rules = (d.folder_rules || []).slice();
      const old = rules[idx] || {};
      const next = {
        type: type,
        enabled: old.enabled !== false,
        category: old.category,
        note: old.note || '',
      };
      if (type === 'pair') {
        next.exe = old.exe || '{stem}.exe';
        next.sibling = old.sibling || '';
      } else {
        next.pattern = old.pattern || '';
      }
      rules[idx] = next;
      return Object.assign({}, d, { folder_rules: rules });
    });
  }

  function addRule() {
    setDraft(function (d) {
      if (!d) return d;
      const rules = (d.folder_rules || []).slice();
      rules.push({
        type: 'glob',
        pattern: '',
        category: d.categories.length ? d.categories[0].id : 'game',
        enabled: true,
        note: '',
      });
      return Object.assign({}, d, { folder_rules: rules });
    });
  }

  function deleteRule(idx) {
    setDraft(function (d) {
      if (!d) return d;
      const next = (d.folder_rules || []).slice();
      next.splice(idx, 1);
      return Object.assign({}, d, { folder_rules: next });
    });
  }

  function deleteCategory(idx) {
    setDraft(function (d) {
      if (!d) return d;
      const next = d.categories.slice();
      next.splice(idx, 1);
      return Object.assign({}, d, { categories: next });
    });
  }

  function addCategory() {
    setDraft(function (d) {
      if (!d) return d;
      // 默认名避开已有名称（连加两次不改名会触发引擎重名校验，保存被整单拒绝）
      const existing = new Set(d.categories.map(function (c) {
        return String(c.name || '').trim().toLowerCase();
      }));
      let name = '新分类';
      let n = 2;
      while (existing.has(name.toLowerCase())) { name = '新分类 ' + n; n++; }
      return Object.assign({}, d, {
        categories: d.categories.concat([{
          id: 'cat_' + Date.now().toString(36),
          name: name,
          enabled: true,
          extensions: [],
          keywords: [],
        }]),
      });
    });
  }

  async function restoreDefaultRules() {
    try {
      const rules = await window.orgile.ruleDefaults();
      setDraft(function (d) { return d ? Object.assign({}, d, { folder_rules: rules }) : d; });
    } catch (e) {
      setModal({ kind: 'error', title: '获取默认规则失败', message: (e && e.message) || String(e) });
    }
  }

  // ---------- 回调：日志与撤销 ----------

  async function openLogsPage() {
    setModal({ kind: 'logs' });
    setBatches(null);
    setBatchesError('');
    try {
      const info = await window.orgile.logsInfo();
      const list = await window.orgile.undoList();
      setLogsInfo(info);
      setBatches(list);
    } catch (e) {
      setBatchesError((e && e.message) || String(e));
    }
  }

  async function showBatchDetail(batchId) {
    try {
      const recs = await window.orgile.undoRead(batchId);
      setModal({ kind: 'batch-detail', batchId: batchId, recs: recs });
    } catch (e) {
      setModal({ kind: 'error', title: '读取明细失败', message: (e && e.message) || String(e) });
    }
  }

  function confirmUndo(batch) {
    setModal({ kind: 'undo-confirm', batch: batch });
  }

  async function runUndo(batchId) {
    setJobRunning(true);
    setJobText('正在撤销…');
    setProgress({ done: 0, total: 0 });
    try {
      const result = await window.orgile.undoRun(batchId);
      setModal({ kind: 'job-result', result: result, isMove: false });
    } catch (e) {
      setModal({ kind: 'error', title: '撤销失败', message: (e && e.message) || String(e) });
    } finally {
      setJobRunning(false);
    }
  }

  function openLogsExternal() {
    setModal(null);
    window.orgile.openLogs().catch(function (e) {
      setModal({ kind: 'error', title: '无法打开日志', message: (e && e.message) || String(e) });
    });
  }

  // ---------- 回调：修改分类 ----------
  // pick（用户所选分类）是弹窗内交互 State，由 ChangeCategoryDialog 本地持有；
  // 打开时经 modal.initialPick 播种初值，确认时显式回传，顶层不再持有 catPick。

  function openChangeCategory(item) {
    const initialPick = item.manual && overrides[item.path] ? overrides[item.path] : AUTO_VALUE;
    setModal({ kind: 'change-category', item: item, initialPick: initialPick });
  }

  async function applyCategoryChange(item, pick) {
    const next = Object.assign({}, overridesRef.current);
    if (!pick || pick === AUTO_VALUE) delete next[item.path];
    else next[item.path] = pick;
    overridesRef.current = next;
    setOverrides(next);
    setModal(null);
    await replan();
  }

  // ---------- 事件与初始化 ----------

  useEffect(function () {
    const offProgress = window.orgile.onProgress(function (p) {
      setProgress({ done: p.done || 0, total: p.total || 0 });
      setJobText('进度 ' + (p.done || 0) + '/' + (p.total || 0) + '：' + p.name + '（' + p.status + '）');
    });
    const offConflict = window.orgile.onConflictAsk(function (info) {
      setModal({ kind: 'conflict', info: info });
    });
    return function () {
      offProgress();
      offConflict();
    };
  }, []);

  useEffect(function () {
    window.orgile.getConfig().then(function (r) {
      setCfg(r.config);
      setConfigPath(r.configPath);
    }).catch(function (e) {
      setModal({ kind: 'error', title: '加载配置失败', message: (e && e.message) || String(e) });
    });
  }, []);

  // ---------- DATA+回调切片（组件只消费此对象） ----------

  const dataCtx = {
    // 扫描/计划/预览（overrides 为快照与手动分类回传所需的全局 DATA）
    scan: scan, plan: plan, groups: groups, pendingItems: pendingItems, unchecked: unchecked,
    overrides: overrides,
    togglePaths: togglePaths, allChecked: allChecked, someChecked: someChecked, conflictN: conflictN,
    lastDir: lastDir, busy: busy, jobRunning: jobRunning, cfg: cfg, selectedPaths: selectedPaths,
    jobText: jobText, progress: progress, pct: pct, showJobbar: showJobbar,
    // 首页动作
    pickDir: pickDir, doScan: doScan, confirmExecute: confirmExecute, cancelJob: cancelJob,
    openSettings: openSettings, openLogsPage: openLogsPage, openChangeCategory: openChangeCategory,
    // 执行与修改分类（弹窗消费）
    runExecute: runExecute, applyCategoryChange: applyCategoryChange,
    // 设置草稿 DATA 与编辑回调（SettingsBody/SettingsFooter 消费）
    draft: draft, setDraft: setDraft, saveError: saveError, setSaveError: setSaveError,
    configPath: configPath, draftPatch: draftPatch, patchCategory: patchCategory, patchRule: patchRule,
    setRuleType: setRuleType, addCategory: addCategory, addRule: addRule,
    deleteCategory: deleteCategory, deleteRule: deleteRule,
    restoreDefaultRules: restoreDefaultRules, closeSettings: closeSettings,
    saveSettings: saveSettings, resetAll: resetAll, setModal: setModal,
    // 日志与撤销（弹窗消费）
    batches: batches, batchesError: batchesError, logsInfo: logsInfo,
    showBatchDetail: showBatchDetail, confirmUndo: confirmUndo, runUndo: runUndo,
    openLogsExternal: openLogsExternal,
  };

  return {
    dataCtx: dataCtx,
    modal: modal,
    location: location,
    doScan: doScan,
    openSettings: openSettings,
    closeSettings: closeSettings,
  };
}