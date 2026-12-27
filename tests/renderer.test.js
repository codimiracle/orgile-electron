'use strict';
/**
 * 渲染层功能冒烟测试（jsdom）：加载真实构建产物 dist/（index.html + assets/index.js），
 * 在 window.orgile IPC 模拟环境下验证 React 渲染层的挂载与核心交互。
 *
 * 定位：本测试不替代 Electron GUI 自检（node_modules\electron\dist\electron.exe . --smoke，
 * 结果见 docs/smoke-result.json）——GUI 自检覆盖真实 Chromium 渲染与截图；
 * 本测试覆盖渲染层逻辑、DOM 结构与弹窗流程，可在受限环境中直接运行：
 *
 *     node tests/renderer.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, requestInterceptor } = require('jsdom');
const { pathToFileURL, fileURLToPath } = require('node:url');

const DIST = path.join(__dirname, '..', 'dist');
const DIST_HTML = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');

// jsdom 31 资源模型：拦截 file:// 请求，直接从磁盘读取并返回 Response
const resources = {
  interceptors: [
    requestInterceptor(function (request) {
      if (request.url.startsWith('file:')) {
        const filePath = fileURLToPath(request.url);
        const content = fs.readFileSync(filePath);
        let type = 'text/html';
        if (filePath.endsWith('.js')) type = 'application/javascript';
        else if (filePath.endsWith('.css')) type = 'text/css';
        return new Response(content, { headers: { 'Content-Type': type } });
      }
      // 返回 undefined 让请求正常进行
    }),
  ],
};

// ---------- 固定数据（与主进程 IPC 视图同构） ----------

const config = {
  categories: [
    { id: 'image', name: '图片', enabled: true, extensions: ['jpg', 'png'], keywords: [] },
    { id: 'video', name: '视频', enabled: true, extensions: ['mp4'], keywords: [] },
    { id: 'music', name: '音乐', enabled: true, extensions: ['mp3'], keywords: [] },
    { id: 'doc', name: '文档', enabled: true, extensions: ['pdf', 'docx'], keywords: [] },
    { id: 'game', name: '游戏', enabled: true, extensions: [], keywords: [] },
    { id: 'software', name: '软件', enabled: true, extensions: [], keywords: [] },
    { id: 'archive', name: '压缩包', enabled: true, extensions: ['zip', '7z'], keywords: [] },
    { id: 'other', name: '其他', enabled: true, extensions: [], keywords: [] },
  ],
  folder_rules: [
    { type: 'glob', pattern: 'UnityPlayer.dll', category: 'game', enabled: true, note: 'Unity 引擎' },
    { type: 'pair', exe: '{stem}.exe', sibling: '{stem}_Data', category: 'game', enabled: true, note: 'Unity 配对' },
  ],
  conflict_policy: 'ask',
  log_location: 'appdata',
  log_retention_days: 0,
  auto_execute: false,
  scan: { skip_hidden: true },
};

function planViewFor(dir) {
  return {
    targetDir: dir,
    movedCount: 3,
    skippedCount: 0,
    conflictCount: 0,
    items: [
      { name: 'a.mp4', path: path.join(dir, 'a.mp4'), isDir: false, size: 1024, categoryId: 'video', categoryName: '视频', tier: 1, reason: '扩展名 mp4', manual: false, targetPath: path.join(dir, '视频', 'a.mp4'), conflict: false, status: 'pending', selected: true },
      { name: 'song.mp3', path: path.join(dir, 'song.mp3'), isDir: false, size: 2048, categoryId: 'music', categoryName: '音乐', tier: 1, reason: '扩展名 mp3', manual: false, targetPath: path.join(dir, '音乐', 'song.mp3'), conflict: false, status: 'pending', selected: true },
      { name: 'DemoFolder', path: path.join(dir, 'DemoFolder'), isDir: true, size: 0, categoryId: 'game', categoryName: '游戏', tier: 2, reason: '识别规则：Unity 配对', manual: false, targetPath: path.join(dir, '游戏', 'DemoFolder'), conflict: false, status: 'pending', selected: true },
    ],
  };
}

function scanViewFor(dir) {
  return {
    targetDir: dir,
    errors: [],
    skippedHidden: 0,
    excluded: ['游戏', '软件'],
    hiddenQueryFailed: false,
    count: 3,
  };
}

function mockOrgile() {
  const handlers = { progress: null, conflict: null };
  const calls = { execute: [], resolves: [] };
  const api = {
    handlers: handlers,
    calls: calls,
    pickDir: async function () { return null; },
    scan: async function (dir) {
      return { scan: scanViewFor(dir), plan: planViewFor(dir), config: config };
    },
    replan: async function () { return planViewFor('mock'); },
    execute: async function (payload) {
      calls.execute.push(payload);
      return { batchId: 'b1', movedCount: 3, skippedCount: 0, failed: [], cancelled: false, summary: '' };
    },
    cancel: async function () { return true; },
    resolveConflict: async function (id, choice) {
      calls.resolves.push([id, choice]);
      return true;
    },
    undoList: async function () { return []; },
    undoRead: async function () { return []; },
    undoRun: async function () {
      return { batchId: 'b1', restoredCount: 3, skippedCount: 0, failed: [], cancelled: false, summary: '' };
    },
    logsInfo: async function () { return { logDir: 'X', csvPath: 'Y', batchDir: 'Z' }; },
    openLogs: async function () { return 'Y'; },
    getConfig: async function () { return { config: config, configPath: 'C:\\mock\\config.json' }; },
    saveConfig: async function (cfgIn) { return cfgIn; },
    resetConfig: async function () { return config; },
    ruleDefaults: async function () { return config.folder_rules; },
    onProgress: function (cb) { handlers.progress = cb; return function () {}; },
    onConflictAsk: function (cb) { handlers.conflict = cb; return function () {}; },
  };
  return api;
}

// ---------- DOM 环境 ----------

// 直接加载真实构建产物 index.html（含脚本标签的实际位置），
// 确保测试覆盖产物的真实加载路径（脚本在 <head> 或 <body> 均可挂载）。
async function createApp() {
  const dom = new JSDOM(DIST_HTML, {
    url: pathToFileURL(path.join(DIST, 'index.html')).href,
    runScripts: 'dangerously',
    resources: resources,
    pretendToBeVisual: true,
    beforeParse: function (window) {
      // jsdom 缺少部分浏览器 API，为 Radix 组件提供最小垫片
      window.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
      // Radix Select 打开时会把选中项 scrollIntoView，jsdom 未实现该方法
      if (!window.Element.prototype.scrollIntoView) {
        window.Element.prototype.scrollIntoView = function () {};
      }
      if (!window.matchMedia) {
        window.matchMedia = function (q) {
          return {
            matches: false, media: q, onchange: null,
            addListener: function () {}, removeListener: function () {},
            addEventListener: function () {}, removeEventListener: function () {},
            dispatchEvent: function () { return false; },
          };
        };
      }
      window.orgile = mockOrgile();
    },
  });
  return dom;
}

async function waitFor(target, predicate, timeoutMs) {
  const t0 = Date.now();
  for (;;) {
    // target 可为 JSDOM 实例或 Document
    const doc = target.window ? target.window.document : target;
    if (predicate(doc)) return;
    if (Date.now() - t0 > (timeoutMs || 4000)) throw new Error('等待 DOM 条件超时');
    await new Promise(function (r) { setTimeout(r, 30); });
  }
}

function bodyText(doc) { return doc.body.textContent || ''; }

// Radix Tabs 经 mousedown 激活（jsdom 中 click() 不触发 mousedown）
function activateTab(dom, label) {
  const doc = dom.window.document;
  const trigger = Array.from(doc.querySelectorAll('[role="tab"]')).find(function (t) {
    return (t.textContent || '').trim() === label;
  });
  if (!trigger) throw new Error('标签不存在：' + label);
  trigger.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
}

// 受控 Input 写值：原生 setter + input 事件触发 React onChange
function setNativeValue(dom, input, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

function buttons(doc, label) {
  return Array.from(doc.querySelectorAll('button')).filter(function (b) {
    return (b.textContent || '').trim() === label;
  });
}

function findButton(doc, label) {
  const list = buttons(doc, label);
  return list.length ? list[0] : null;
}

// 弹窗作用域查询：Dialog 内容经 Portal 渲染（role="dialog"），
// 文本与按钮一律限定在弹窗内查找，避免与页面同名文本互相干扰。
function dialogEl(doc) { return doc.querySelector('[role="dialog"]'); }
function dialogText(doc) {
  const d = dialogEl(doc);
  return d ? (d.textContent || '') : '';
}
function findButtonIn(root, label) {
  const list = Array.from(root.querySelectorAll('button')).filter(function (b) {
    return (b.textContent || '').trim() === label;
  });
  return list.length ? list[0] : null;
}

// ---------- 测试 ----------

test('CSS 单独文件管线：HTML 有 <link>、CSS 文件存在且内容完整、JS 不再注入样式', async function () {
  // Vite 8（IIFE + cssCodeSplit:false）应把 CSS 输出为单独文件并由 build-html 注入 <link>；
  // 样式不再依赖 JS 运行时注入，即使脚本异常页面仍保有样式。
  const link = DIST_HTML.match(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/);
  assert.ok(link, '产物 index.html 应有 stylesheet <link>');
  assert.ok(!DIST_HTML.includes('crossorigin'), '产物 HTML 不应带 crossorigin（file:// 兼容）');
  const cssFile = path.join(DIST, link[1].replace(/^\.\//, ''));
  assert.ok(fs.existsSync(cssFile), 'link 引用的 CSS 文件应存在：' + cssFile);
  const css = fs.readFileSync(cssFile, 'utf8');
  // preflight / 主题变量 / 工具类 / 中文字体，缺一不可
  for (const probe of ['*,:before', '--primary:', '--background:', '--radius:', '.bg-primary', '.rounded-lg', 'Microsoft YaHei']) {
    assert.ok(css.includes(probe), 'CSS 缺少：' + probe);
  }
  // JS 打包产物不应再含运行时 style 注入代码
  const js = fs.readFileSync(path.join(DIST, 'assets', 'index.js'), 'utf8');
  assert.ok(!js.includes('__vite_style__'), 'JS 不应再含 CSS 注入代码');
});

test('渲染层挂载：app-ready 根节点、空态提示与 __orgile 钩子', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    const doc = dom.window.document;
    assert.ok(bodyText(doc).includes('请选择一个目录开始整理'), '应显示空态提示');
    assert.ok(bodyText(doc).includes('不会进入子文件夹内部'), '应显示安全承诺文案');
    const hook = dom.window.__orgile;
    assert.ok(hook, '__orgile 钩子应存在');
    assert.strictEqual(typeof hook.doScan, 'function');
    assert.strictEqual(typeof hook.openSettings, 'function');
    assert.strictEqual(typeof hook.closeSettings, 'function');
    assert.strictEqual(typeof hook.state, 'object');
  } finally {
    dom.window.close();
  }
});

test('扫描视图：统计卡片、排除提示与分组表格', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('一级项目'); });
    // 统计卡片
    for (const label of ['一级项目', '待移动', '已整理/跳过', '同名冲突', '隐藏跳过', '排除目录', '错误']) {
      assert.ok(bodyText(doc).includes(label), '统计卡片缺少：' + label);
    }
    // 排除提示
    assert.ok(bodyText(doc).includes('已排除分类文件夹与内置目录'), '应显示排除提示');
    // 分组预览
    assert.ok(bodyText(doc).includes('整理预览（按分类分组）'), '应显示预览标题');
    assert.ok(bodyText(doc).includes('a.mp4'));
    assert.ok(bodyText(doc).includes('song.mp3'));
    assert.ok(bodyText(doc).includes('DemoFolder'));
    assert.ok(bodyText(doc).includes('共 1 项，待移动 1 项'), '分组计数应正确');
    // 每行一个"修改分类"按钮
    assert.strictEqual(buttons(doc, '修改分类').length, 3, '应有 3 个修改分类按钮');
    // 执行整理按钮可用（有待移动项）
    const execBtn = findButton(doc, '执行整理');
    assert.ok(execBtn, '执行整理按钮应存在');
    assert.strictEqual(execBtn.disabled, false, '有待移动项时执行按钮应可用');
    // 目录路径已回填
    const input = doc.querySelector('input[readonly]');
    assert.ok(input, '目录路径输入框应存在');
    assert.strictEqual(input.value, 'D:/mock/dir');
  } finally {
    dom.window.close();
  }
});

test('设置页视图：三个标签页、规则页内容与返回', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await waitFor(dom, function () { return dom.window.__orgile.state.cfg != null; });
    dom.window.__orgile.openSettings();
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('基本设置'); });
    assert.ok(bodyText(doc).includes('分类管理'), '应有分类管理标签');
    assert.ok(bodyText(doc).includes('识别规则'), '应有识别规则标签');
    // 基本设置页内容
    assert.ok(bodyText(doc).includes('冲突策略'));
    assert.ok(bodyText(doc).includes('日志保留天数'));
    assert.ok(bodyText(doc).includes('C:\\mock\\config.json'), '应显示配置文件路径');
    // 切换到识别规则页
    const rulesTrigger = Array.from(doc.querySelectorAll('[role="tab"]')).find(function (t) {
      return (t.textContent || '').trim() === '识别规则';
    });
    assert.ok(rulesTrigger, '识别规则标签应可点击');
    // Radix Tabs 经 mousedown 激活（jsdom 中 click() 不触发 mousedown）
    rulesTrigger.dispatchEvent(new dom.window.MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0,
    }));
    await new Promise(function (r) { setTimeout(r, 100); });
    assert.ok(bodyText(doc).includes('恢复默认识别规则'), '规则页应有恢复默认按钮');
    // 规则的模式/说明渲染在 input 值中（不出现在 textContent）
    const inputValues = Array.from(doc.querySelectorAll('input')).map(function (i) { return i.value; });
    assert.ok(inputValues.includes('Unity 配对'), '规则表应显示默认规则说明');
    assert.ok(inputValues.includes('UnityPlayer.dll'), '规则表应显示 glob 模式');
    // 关闭
    dom.window.__orgile.closeSettings();
    await waitFor(doc, function (d) { return !bodyText(d).includes('恢复全部默认设置'); });
  } finally {
    dom.window.close();
  }
});

test('执行确认弹窗：打开与取消', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('整理预览'); });
    findButton(doc, '执行整理').click();
    await waitFor(doc, function (d) { return bodyText(d).includes('确认执行整理'); });
    assert.ok(bodyText(doc).includes('将移动'), '应显示移动数量');
    assert.ok(bodyText(doc).includes('D:/mock/dir'), '应显示目标目录');
    findButton(doc, '取消').click();
    await waitFor(doc, function (d) { return !bodyText(d).includes('确认执行整理'); });
    assert.strictEqual(dom.window.orgile.calls.execute.length, 0, '取消后不应触发执行');
  } finally {
    dom.window.close();
  }
});

test('冲突询问弹窗：三按钮、不可关闭、选择跳过回传', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    const doc = dom.window.document;
    dom.window.orgile.handlers.conflict({
      id: 'ask_1', kind: 'move', name: 'a.mp4',
      src: 'D:/mock/a.mp4', dst: 'D:/mock/视频/a.mp4',
      message: '目标位置已存在同名项，如何处理？',
    });
    await waitFor(doc, function (d) { return bodyText(d).includes('移动冲突'); });
    assert.ok(bodyText(doc).includes('目标位置已存在同名项'), '应显示询问信息');
    assert.ok(bodyText(doc).includes('重命名（追加 _1、_2…）'));
    assert.ok(bodyText(doc).includes('跳过此项'));
    assert.ok(bodyText(doc).includes('取消任务'));
    // 不可关闭：不应出现关闭按钮
    const closeBtns = Array.from(doc.querySelectorAll('button')).filter(function (b) {
      return (b.textContent || '').includes('关闭');
    });
    assert.strictEqual(closeBtns.length, 0, '冲突弹窗不应有关闭按钮');
    // 选择"跳过此项"
    findButton(doc, '跳过此项').click();
    await waitFor(doc, function (d) { return !bodyText(d).includes('移动冲突'); });
    assert.deepStrictEqual(dom.window.orgile.calls.resolves, [['ask_1', 'skip']]);
  } finally {
    dom.window.close();
  }
});

test('日志与撤销弹窗：空批次列表', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    const doc = dom.window.document;
    const logBtn = doc.querySelector('button[title="日志与撤销"]');
    assert.ok(logBtn, '日志入口应为带 title 的图标按钮');
    logBtn.click();
    await waitFor(doc, function (d) { return bodyText(d).includes('暂无批次记录'); });
    assert.ok(bodyText(doc).includes('打开活动日志'), '应有打开活动日志按钮');
    findButton(doc, '关闭').click();
    await waitFor(doc, function (d) { return !bodyText(d).includes('暂无批次记录'); });
  } finally {
    dom.window.close();
  }
});

test('长名称省略与 Tooltip：名称/目标位置截断显示，title 携带全文', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    // 覆盖 scan 返回超长名称条目（固定夹具保持短名，避免影响其他用例的计数断言）
    const longName = '20241231_年度工作总结暨明年工作规划汇报材料_最终定稿_修订版_v13_终(1).docx';
    const longTarget = 'D:/mock/dir/文档/' + longName;
    dom.window.orgile.scan = async function (dir) {
      return {
        scan: { targetDir: dir, errors: [], skippedHidden: 0, excluded: [], hiddenQueryFailed: false, count: 1 },
        plan: {
          targetDir: dir, movedCount: 1, skippedCount: 0, conflictCount: 0,
          items: [{
            name: longName, path: dir + '/' + longName, isDir: false, size: 2048,
            categoryId: 'doc', categoryName: '文档', tier: 1, reason: '扩展名 docx',
            manual: false, targetPath: longTarget, conflict: false, status: 'pending', selected: true,
          }],
        },
        config: config,
      };
    };
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('整理预览'); });
    const titled = Array.from(doc.querySelectorAll('span[title]'));
    const nameEl = titled.find(function (s) { return s.getAttribute('title') === longName; });
    assert.ok(nameEl, '名称列应带 title=完整文件名（Tooltip）');
    assert.ok(nameEl.className.includes('truncate'), '名称列应使用 truncate 单行省略');
    assert.ok(nameEl.className.includes('min-w-0'), '名称列 flex 子项应可收缩（min-w-0）');
    assert.strictEqual(nameEl.textContent, longName, '截断仅为视觉层，textContent 应为全文');
    const targetEl = titled.find(function (s) { return s.getAttribute('title') === longTarget; });
    assert.ok(targetEl, '目标位置列应带 title=完整路径（Tooltip）');
    assert.ok(targetEl.className.includes('truncate'), '目标位置列应使用 truncate 单行省略');
    // 名称单元格容器应有限宽（防止长名称撑爆表格）
    const nameCellDiv = nameEl.closest('div');
    assert.ok(nameCellDiv && /max-w-/.test(nameCellDiv.className), '名称单元格容器应有限宽约束');
  } finally {
    dom.window.close();
  }
});

test('header 简约化：无标题 h1，设置/日志为小图标按钮且 title 可达', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await waitFor(dom, function () { return dom.window.__orgile.state.cfg != null; });
    const doc = dom.window.document;
    assert.ok(!doc.querySelector('header h1'), 'header 不应再有标题');
    const setBtn = doc.querySelector('header button[title="设置"]');
    const logBtn = doc.querySelector('header button[title="日志与撤销"]');
    assert.ok(setBtn, '设置应为带 title 的图标按钮');
    assert.ok(logBtn, '日志与撤销应为带 title 的图标按钮');
    assert.strictEqual((setBtn.textContent || '').trim(), '', '设置图标按钮不应含文字');
    assert.strictEqual((logBtn.textContent || '').trim(), '', '日志图标按钮不应含文字');
    // 点击图标按钮可打开对应弹窗
    setBtn.click();
    await waitFor(doc, function (d) { return bodyText(d).includes('基本设置'); });
    dom.window.__orgile.closeSettings();
    await waitFor(doc, function (d) { return !bodyText(d).includes('基本设置'); });
    // 路由切换后 HomePage 会卸载重建，回首页后须重新查询按钮（旧节点已脱离文档）
    const logBtn2 = doc.querySelector('button[title="日志与撤销"]');
    assert.ok(logBtn2, '返回首页后日志图标按钮应存在');
    logBtn2.click();
    await waitFor(doc, function (d) { return bodyText(d).includes('批次记录查看与撤销操作'); });
  } finally {
    dom.window.close();
  }
});
test('设置分类管理：新增默认名唯一、内联校验标红、操作列图标删除', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await waitFor(dom, function () { return dom.window.__orgile.state.cfg != null; });
    dom.window.__orgile.openSettings();
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('基本设置'); });
    assert.ok(!findButton(doc, '添加分类'), '基本设置标签不应渲染添加 footer');
    assert.ok(!findButton(doc, '恢复默认识别规则'), '基本设置页头不应显示恢复默认识别规则');
    activateTab(dom, '分类管理');
    await waitFor(doc, function (d) { return bodyText(d).includes('扩展名（逗号分隔）'); });
    const rowsBefore = doc.querySelectorAll('table tbody tr').length;
    const addBtn = findButton(doc, '添加分类');
    assert.ok(addBtn, '应有添加分类按钮');
    const addFooter = addBtn.closest('footer');
    assert.ok(addFooter, '添加按钮应位于底部常驻 footer');
    assert.ok(!addFooter.closest('main'), '添加 footer 应在滚动主区域之外（锚定窗口底部，不悬浮表格上）');
    addBtn.click();
    await waitFor(doc, function (d) { return d.querySelectorAll('table tbody tr').length === rowsBefore + 1; });
    addBtn.click();
    await waitFor(doc, function (d) { return d.querySelectorAll('table tbody tr').length === rowsBefore + 2; });
    // 连加两次默认名唯一（新分类 / 新分类 2），避免重名校验死路
    const nameInputs = function () {
      return Array.from(doc.querySelectorAll('table tbody tr')).map(function (tr) {
        const inp = tr.querySelectorAll('input')[0];
        return inp ? inp.value : '';
      });
    };
    const names = nameInputs();
    assert.ok(names.includes('新分类') && names.includes('新分类 2'), '新增默认名应唯一：' + names.slice(-2).join(','));
    // 非法名称内联标红 + 提示
    const lastRowInputs = doc.querySelectorAll('table tbody tr')[rowsBefore + 1].querySelectorAll('input');
    setNativeValue(dom, lastRowInputs[0], 'a/b');
    await waitFor(doc, function (d) { return bodyText(d).includes('名称含非法字符'); });
    assert.ok(lastRowInputs[0].className.includes('border-destructive'), '非法名称输入框应标红');
    setNativeValue(dom, lastRowInputs[0], '合法名称');
    await waitFor(doc, function (d) { return !bodyText(d).includes('名称含非法字符'); });
    // 操作列：图标按钮（无文字）可删除该行
    const delBtns = Array.from(doc.querySelectorAll('button[title="删除该分类"]'));
    assert.ok(delBtns.length === rowsBefore + 2, '每个数据行应有删除图标按钮');
    assert.strictEqual((delBtns[delBtns.length - 1].textContent || '').trim(), '', '删除应为纯图标按钮');
    delBtns[delBtns.length - 1].click();
    await waitFor(doc, function (d) { return d.querySelectorAll('table tbody tr').length === rowsBefore + 1; });
  } finally {
    dom.window.close();
  }
});

test('设置识别规则：新增内联必填提示、填写后消除、操作列图标删除', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await waitFor(dom, function () { return dom.window.__orgile.state.cfg != null; });
    dom.window.__orgile.openSettings();
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('基本设置'); });
    activateTab(dom, '识别规则');
    await waitFor(doc, function (d) { return bodyText(d).includes('恢复默认识别规则'); });
    const restoreBtn = findButton(doc, '恢复默认识别规则');
    assert.ok(restoreBtn && restoreBtn.closest('header'), '恢复默认识别规则应在设置页页头动作区');
    const rowsBefore = doc.querySelectorAll('table tbody tr').length;
    const addBtn = findButton(doc, '添加规则');
    assert.ok(addBtn, '应有添加规则按钮');
    const addFooter = addBtn.closest('footer');
    assert.ok(addFooter, '添加按钮应位于底部常驻 footer');
    assert.ok(!addFooter.closest('main'), '添加 footer 应在滚动主区域之外（锚定窗口底部，不悬浮表格上）');
    addBtn.click();
    await waitFor(doc, function (d) { return d.querySelectorAll('table tbody tr').length === rowsBefore + 1; });
    // 空 glob 模式：行内提示 + 输入框标红（保存前即可见，避免死路）
    await waitFor(doc, function (d) { return bodyText(d).includes('glob 模式不能为空'); });
    const lastRow = doc.querySelectorAll('table tbody tr')[rowsBefore];
    const patternInput = lastRow.querySelectorAll('input')[0];
    assert.ok(patternInput.className.includes('border-destructive'), '空模式输入框应标红');
    setNativeValue(dom, patternInput, '*_data');
    await waitFor(doc, function (d) { return !bodyText(d).includes('glob 模式不能为空'); });
    assert.ok(!patternInput.className.includes('border-destructive'), '填写后应取消标红');
    // 操作列图标删除
    const delBtns = Array.from(doc.querySelectorAll('button[title="删除该规则"]'));
    assert.ok(delBtns.length === rowsBefore + 1, '每个数据行应有删除图标按钮');
    assert.strictEqual((delBtns[delBtns.length - 1].textContent || '').trim(), '', '删除应为纯图标按钮');
    delBtns[delBtns.length - 1].click();
    await waitFor(doc, function (d) { return d.querySelectorAll('table tbody tr').length === rowsBefore; });
  } finally {
    dom.window.close();
  }
});

// ---------- 弹窗映射表（DIALOG_DEFS）全覆盖回归 ----------
// 至此 9 种 kind 全部有常驻回归：execute-confirm/conflict/logs（上方既有用例）
// + error/job-result/change-category/reset-confirm/batch-detail/undo-confirm（以下用例）。
// 大重构（二/三）期间曾以一次性探针验证后删除，本组用例将其固化为可重复回归。

test('错误弹窗：扫描失败提示与「知道了」关闭', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    // 让 scan 抛错：doScan 捕获后经 modal({kind:'error'}) 展示
    dom.window.orgile.scan = async function () { throw new Error('模拟扫描失败'); };
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return dialogText(d).includes('扫描失败'); });
    assert.ok(dialogText(doc).includes('操作未能完成，请查看以下信息。'), '应有错误弹窗固定描述');
    assert.ok(dialogText(doc).includes('模拟扫描失败'), '应展示错误消息');
    assert.ok(findButtonIn(dialogEl(doc), '知道了'), '应有「知道了」按钮');
    findButtonIn(dialogEl(doc), '知道了').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
  } finally {
    dom.window.close();
  }
});

test('任务结果弹窗：执行成功态与取消/失败态', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('整理预览'); });
    // 成功态：默认 execute 返回 movedCount 3
    findButton(doc, '执行整理').click();
    await waitFor(doc, function (d) { return bodyText(d).includes('确认执行整理'); });
    findButton(doc, '执行').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('执行完成'); });
    assert.ok(dialogText(doc).includes('成功移动 3 项；跳过 0 项；失败 0 项。'), '应显示成功统计');
    assert.ok(dialogText(doc).includes('批次：b1'), '应显示批次号');
    assert.ok(!dialogText(doc).includes('任务被取消'), '成功态不应显示取消提示');
    assert.ok(findButtonIn(dialogEl(doc), '打开活动日志'), '应有打开活动日志按钮');
    findButtonIn(dialogEl(doc), '关闭').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
    // 取消+失败态：覆写 execute 返回 cancelled 与 failed 列表
    dom.window.orgile.execute = async function () {
      return {
        batchId: 'b2', movedCount: 1, skippedCount: 2,
        failed: [{ path: 'D:/mock/x.mp4', error: '磁盘已满' }],
        cancelled: true, summary: '',
      };
    };
    findButton(doc, '执行整理').click();
    await waitFor(doc, function (d) { return bodyText(d).includes('确认执行整理'); });
    findButton(doc, '执行').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('执行完成'); });
    assert.ok(dialogText(doc).includes('任务被取消，尚未处理的项目保留在原位置。'), '应显示取消提示');
    assert.ok(dialogText(doc).includes('成功移动 1 项；跳过 2 项；失败 1 项。'), '应显示混合统计');
    assert.ok(dialogText(doc).includes('✖ D:/mock/x.mp4：磁盘已满'), '应列出失败明细');
    assert.ok(dialogText(doc).includes('批次：b2'), '应显示批次号');
    findButtonIn(dialogEl(doc), '关闭').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
  } finally {
    dom.window.close();
  }
});

test('修改分类弹窗：取消不改数据、选分类确认后回传 overrides 并 replan', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await dom.window.__orgile.doScan('D:/mock/dir');
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('整理预览'); });
    const replanCalls = [];
    const origReplan = dom.window.orgile.replan;
    dom.window.orgile.replan = async function (ov) { replanCalls.push(ov); return origReplan(); };
    // 打开：展示项目与当前判定
    buttons(doc, '修改分类')[0].click();
    await waitFor(doc, function (d) { return dialogText(d).includes('修改分类'); });
    assert.ok(dialogText(doc).includes('为该项目选择目标分类，或恢复自动判定。'), '应有弹窗描述');
    assert.ok(dialogText(doc).includes('a.mp4'), '应显示项目名');
    assert.ok(dialogText(doc).includes('当前判定：视频（扩展名 mp4）'), '应显示当前判定与理由');
    // Radix Select：jsdom 中 pointerType 非 mouse，trigger/option 均经 click 分支响应
    const trigger = dialogEl(doc).querySelector('[role="combobox"]');
    assert.ok(trigger, '应有分类选择器');
    assert.ok(dialogText(doc).includes('恢复自动判定'), '初值应显示「恢复自动判定」（AUTO_VALUE 播种）');
    // 取消路径：不产生任何改动
    findButtonIn(dialogEl(doc), '取消').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
    // overrides 由 jsdom realm 内的 React 创建，deepStrictEqual 会比对原型（跨 realm 不等），
    // 经 JSON 往返归一到本 realm 再比较
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(dom.window.__orgile.state.overrides)),
      {},
      '取消后不应产生 overrides'
    );
    assert.strictEqual(replanCalls.length, 0, '取消后不应 replan');
    // 确认路径：选择「文档」后确定
    buttons(doc, '修改分类')[0].click();
    await waitFor(doc, function (d) { return dialogText(d).includes('修改分类'); });
    dialogEl(doc).querySelector('[role="combobox"]').click();
    await waitFor(doc, function (d) { return d.querySelector('[role="listbox"]'); });
    const opt = Array.from(doc.querySelectorAll('[role="option"]')).find(function (o) {
      return (o.textContent || '').includes('文档（doc）');
    });
    assert.ok(opt, '下拉应列出启用分类');
    opt.click();
    await waitFor(doc, function (d) { return (dialogEl(d) || { textContent: '' }).textContent.includes('文档（doc）'); });
    findButtonIn(dialogEl(doc), '确定').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
    // overrides 以条目 path 为键；夹具 path 经 path.join 构造（Windows 下为反斜杠）
    assert.deepStrictEqual(
      JSON.parse(JSON.stringify(dom.window.__orgile.state.overrides)),
      { [path.join('D:/mock/dir', 'a.mp4')]: 'doc' },
      '确认后 overrides 应记录手动分类'
    );
    assert.strictEqual(replanCalls.length, 1, '确认后应触发一次 replan');
  } finally {
    dom.window.close();
  }
});

test('恢复默认确认弹窗：取消不调用 resetConfig、确定恢复调用一次', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    await waitFor(dom, function () { return dom.window.__orgile.state.cfg != null; });
    dom.window.__orgile.openSettings();
    const doc = dom.window.document;
    await waitFor(doc, function (d) { return bodyText(d).includes('基本设置'); });
    const resetCalls = [];
    const origReset = dom.window.orgile.resetConfig;
    dom.window.orgile.resetConfig = async function () { resetCalls.push(1); return origReset(); };
    // 打开与取消
    findButton(doc, '恢复全部默认设置').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('将把'); });
    assert.ok(dialogText(doc).includes('恢复全部默认设置'), '弹窗标题应为恢复全部默认设置');
    assert.ok(dialogText(doc).includes('将把全部设置（含分类与识别规则）恢复为默认值并保存。确定继续？'), '应有确认文案');
    findButtonIn(dialogEl(doc), '取消').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
    assert.strictEqual(resetCalls.length, 0, '取消后不应调用 resetConfig');
    // 确定恢复
    findButton(doc, '恢复全部默认设置').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('将把'); });
    findButtonIn(dialogEl(doc), '确定恢复').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
    assert.strictEqual(resetCalls.length, 1, '确定恢复应调用一次 resetConfig');
  } finally {
    dom.window.close();
  }
});

const mockBatches = function () {
  return [{
    batchId: 'b1', kind: 'move', kindLabel: '整理', targetDir: 'D:/mock/dir',
    started: '2026-12-24 23:00:00', moved: 3, skipped: 0, failed: 0,
    finished: '2026-12-24 23:01:00', cancelled: false, hasSummary: true,
  }];
};

test('批次明细弹窗：批次列表行内「明细」读取记录、「返回」回列表', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    const doc = dom.window.document;
    dom.window.orgile.undoList = async function () { return mockBatches(); };
    dom.window.orgile.undoRead = async function () {
      return [{
        seq: 1, time: '2026-12-24 23:00:01',
        src: 'D:/mock/dir/a.mp4', dst: 'D:/mock/dir/视频/a.mp4',
        status: 'moved', error: '',
      }];
    };
    doc.querySelector('button[title="日志与撤销"]').click();
    await waitFor(doc, function (d) { return bodyText(d).includes('批次记录查看与撤销操作'); });
    await waitFor(doc, function (d) { return dialogText(d).includes('b1'); });
    // 批次列表行内容
    assert.ok(dialogText(doc).includes('日志目录：X'), '应显示日志目录');
    assert.ok(dialogText(doc).includes('整理'), '应显示批次类型');
    assert.ok(dialogText(doc).includes('3 / 0 / 0'), '应显示成/跳/败统计');
    // 打开明细
    findButtonIn(dialogEl(doc), '明细').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('批次 b1 的记录明细。'); });
    assert.ok(dialogText(doc).includes('批次明细'), '弹窗标题应为批次明细');
    assert.ok(dialogText(doc).includes('b1，共 1 条记录'), '应显示记录数');
    assert.ok(dialogText(doc).includes('D:/mock/dir/视频/a.mp4'), '应显示目标路径');
    assert.ok(dialogText(doc).includes('moved'), '应显示记录结果');
    // 返回：回到批次列表（重新加载）
    findButtonIn(dialogEl(doc), '返回').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('批次记录查看与撤销操作'); });
    await waitFor(doc, function (d) { return dialogText(d).includes('b1'); });
    findButtonIn(dialogEl(doc), '关闭').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
  } finally {
    dom.window.close();
  }
});

test('撤销确认弹窗：取消回列表、开始撤销调用 undoRun 并显示撤销完成', async function () {
  const dom = await createApp();
  try {
    await waitFor(dom, function (doc) { return doc.querySelector('[data-testid="app-ready"]'); });
    const doc = dom.window.document;
    dom.window.orgile.undoList = async function () { return mockBatches(); };
    const undoCalls = [];
    dom.window.orgile.undoRun = async function (id) {
      undoCalls.push(id);
      return { batchId: id, restoredCount: 3, skippedCount: 0, failed: [], cancelled: false, summary: '' };
    };
    doc.querySelector('button[title="日志与撤销"]').click();
    await waitFor(doc, function (d) { return bodyText(d).includes('批次记录查看与撤销操作'); });
    await waitFor(doc, function (d) { return dialogText(d).includes('b1'); });
    // 打开撤销确认
    findButtonIn(dialogEl(doc), '撤销').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('撤销批次'); });
    assert.ok(dialogText(doc).includes('将把批次 b1 中成功移动的 3 个项目移回原位置'), '应有撤销说明');
    assert.ok(dialogText(doc).includes('目标目录：D:/mock/dir'), '应显示目标目录');
    // 取消：回到批次列表
    findButtonIn(dialogEl(doc), '取消').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('批次记录查看与撤销操作'); });
    await waitFor(doc, function (d) { return dialogText(d).includes('b1'); });
    // 开始撤销：job-result（撤销完成）
    findButtonIn(dialogEl(doc), '撤销').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('撤销批次'); });
    findButtonIn(dialogEl(doc), '开始撤销').click();
    await waitFor(doc, function (d) { return dialogText(d).includes('撤销完成'); });
    assert.ok(dialogText(doc).includes('成功恢复 3 项；跳过 0 项；失败 0 项。'), '应显示恢复统计');
    assert.ok(dialogText(doc).includes('批次：b1'), '应显示批次号');
    assert.deepStrictEqual(undoCalls, ['b1'], '应以批次号调用 undoRun');
    findButtonIn(dialogEl(doc), '关闭').click();
    await waitFor(doc, function (d) { return dialogText(d) === ''; });
  } finally {
    dom.window.close();
  }
});
