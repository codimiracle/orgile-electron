import { useRef } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppCtx } from './app-ctx';
import { DialogHost } from './components/dialogs/DialogHost';
import { useAppData } from './hooks/useAppData';
import HomePage from './pages/HomePage';
import SettingsPage from './pages/SettingsPage';

// ---------- 顶层装配层 ----------
// 本文件不含视图结构与状态逻辑：
// - 全局共用 DATA 与回调由 useAppData 维护（交互 State 归各交互面组件本地持有，
//   如设置页 tab、改分类弹窗的 pick，见该文件头注释）；
// - UI 全部在 pages/（路由页）与 components/（弹窗、设置区块）；
// - 此处只装配路由、弹窗宿主与调试自检钩子（window.__orgile，供主进程冒烟自检）。

export default function App() {
  const { dataCtx, modal, location, doScan, openSettings, closeSettings } = useAppData();

  // 调试/自检钩子：仅供主进程冒烟自检与手动调试使用（正常功能不依赖它）
  const apiRef = useRef({});
  apiRef.current = {
    doScan: doScan,
    openSettings: openSettings,
    closeSettings: closeSettings,
    snapshot: function () {
      return {
        cfg: dataCtx.cfg, configPath: dataCtx.configPath, lastDir: dataCtx.lastDir,
        scan: dataCtx.scan, plan: dataCtx.plan, jobRunning: dataCtx.jobRunning,
        modal: modal ? modal.kind : null,
        view: location.pathname,
        overrides: dataCtx.overrides, unchecked: Array.from(dataCtx.unchecked),
      };
    },
  };
  if (typeof window !== 'undefined' && !window.__orgile) {
    window.__orgile = {
      doScan: function (dir) { return apiRef.current.doScan(dir); },
      openSettings: function () { return apiRef.current.openSettings(); },
      closeSettings: function () { return apiRef.current.closeSettings(); },
      get state() { return apiRef.current.snapshot(); },
    };
  }

  return (
    <AppCtx.Provider value={dataCtx}>
      <div data-testid="app-ready" className="flex h-full flex-col">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <DialogHost modal={modal} ctx={dataCtx} />
      </div>
    </AppCtx.Provider>
  );
}