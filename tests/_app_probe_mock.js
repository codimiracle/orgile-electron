// 临时验证用：模拟 window.orgile IPC（与 tests/renderer.test.js 同构），
// 并在 app-ready 后自动触发一次扫描，供无头浏览器截图验证真实渲染。
(function () {
  var config = {
    categories: [
      { id: 'image', name: '图片', enabled: true, extensions: ['jpg', 'png'], keywords: [] },
      { id: 'video', name: '视频', enabled: true, extensions: ['mp4'], keywords: [] },
      { id: 'music', name: '音乐', enabled: true, extensions: ['mp3'], keywords: [] },
      { id: 'doc', name: '文档', enabled: true, extensions: ['pdf', 'docx'], keywords: [] },
      { id: 'game', name: '游戏', enabled: true, extensions: [], keywords: [] },
      { id: 'software', name: '软件', enabled: true, extensions: [], keywords: [] },
      { id: 'archive', name: '压缩包', enabled: true, extensions: ['zip', '7z'], keywords: [] },
      { id: 'other', name: '其他', enabled: true, extensions: [], keywords: [] }
    ],
    folder_rules: [
      { type: 'glob', pattern: 'UnityPlayer.dll', category: 'game', enabled: true, note: 'Unity 引擎' },
      { type: 'pair', exe: '{stem}.exe', sibling: '{stem}_Data', category: 'game', enabled: true, note: 'Unity 配对' }
    ],
    conflict_policy: 'ask',
    log_location: 'appdata',
    log_retention_days: 0,
    auto_execute: false,
    scan: { skip_hidden: true }
  };
  function scanView(dir) {
    return { targetDir: dir, errors: [], skippedHidden: 0, excluded: ['游戏', '软件'], hiddenQueryFailed: false, count: 4 };
  }
  // 超长名称条目：验证名称/目标位置列的单行省略与 title Tooltip
  var LONG_NAME = '20241231_年度工作总结暨明年工作规划汇报材料_最终定稿_修订版_v13_终(1).docx';
  function planView(dir) {
    return {
      targetDir: dir, movedCount: 4, skippedCount: 0, conflictCount: 0,
      items: [
        { name: 'a.mp4', path: dir + '/a.mp4', isDir: false, size: 1024, categoryId: 'video', categoryName: '视频', tier: 1, reason: '扩展名 mp4', manual: false, targetPath: dir + '/视频/a.mp4', conflict: false, status: 'pending', selected: true },
        { name: 'song.mp3', path: dir + '/song.mp3', isDir: false, size: 2048, categoryId: 'music', categoryName: '音乐', tier: 1, reason: '扩展名 mp3', manual: false, targetPath: dir + '/音乐/song.mp3', conflict: false, status: 'pending', selected: true },
        { name: 'DemoFolder', path: dir + '/DemoFolder', isDir: true, size: 0, categoryId: 'game', categoryName: '游戏', tier: 2, reason: '识别规则：Unity 配对', manual: false, targetPath: dir + '/游戏/DemoFolder', conflict: false, status: 'pending', selected: true },
        { name: LONG_NAME, path: dir + '/' + LONG_NAME, isDir: false, size: 3145728, categoryId: 'doc', categoryName: '文档', tier: 1, reason: '扩展名 docx', manual: false, targetPath: dir + '/文档/' + LONG_NAME, conflict: false, status: 'pending', selected: true }
      ]
    };
  }
  window.orgile = {
    pickDir: function () { return Promise.resolve(null); },
    scan: function (dir) { return Promise.resolve({ scan: scanView(dir), plan: planView(dir), config: config }); },
    replan: function () { return Promise.resolve(planView('mock')); },
    execute: function () { return Promise.resolve({ batchId: 'b1', movedCount: 3, skippedCount: 0, failed: [], cancelled: false, summary: '' }); },
    cancel: function () { return Promise.resolve(true); },
    resolveConflict: function () { return Promise.resolve(true); },
    undoList: function () { return Promise.resolve([]); },
    undoRead: function () { return Promise.resolve([]); },
    undoRun: function () { return Promise.resolve({ batchId: 'b1', restoredCount: 0, skippedCount: 0, failed: [], cancelled: false, summary: '' }); },
    logsInfo: function () { return Promise.resolve({ logDir: 'X', csvPath: 'Y', batchDir: 'Z' }); },
    openLogs: function () { return Promise.resolve('Y'); },
    getConfig: function () { return Promise.resolve({ config: config, configPath: 'C:\\Users\\mock\\AppData\\Roaming\\orgile\\config.json' }); },
    saveConfig: function (c) { return Promise.resolve(c); },
    resetConfig: function () { return Promise.resolve(config); },
    ruleDefaults: function () { return Promise.resolve(config.folder_rules); },
    onProgress: function () { return function () {}; },
    onConflictAsk: function () { return function () {}; }
  };
  // app-ready 后按查询参数自动动作，供截图：默认扫描；empty=1 停留空态；settings=1 扫描后开设置
  function poll() {
    var el = document.querySelector('[data-testid="app-ready"]');
    if (el && window.__orgile && typeof window.__orgile.doScan === 'function') {
      if (window.location.search.indexOf('empty=1') >= 0) return;
      window.__orgile.doScan('D:/mock/dir');
      if (window.location.search.indexOf('settings=1') >= 0) {
        setTimeout(function () {
          window.__orgile.openSettings();
          var m = window.location.search.match(/[?&]tab=([a-z]+)/);
          if (m) {
            setTimeout(function () {
              var label = m[1] === 'categories' ? '分类管理' : m[1] === 'rules' ? '识别规则' : '';
              var tabs = document.querySelectorAll('[role="tab"]');
              for (var i = 0; i < tabs.length; i++) {
                if (label && (tabs[i].textContent || '').trim() === label) {
                  tabs[i].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
                  break;
                }
              }
            }, 150);
          }
        }, 300);
      }
      return;
    }
    setTimeout(poll, 50);
  }
  poll();
})();
