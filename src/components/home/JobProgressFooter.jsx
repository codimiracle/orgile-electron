import { useContext } from 'react';
import { AppCtx } from '../../app-ctx';

// ---------- 首页底部进度条：任务进度文本 + 百分比 + 进度条 ----------
// 仅任务运行中或有进度数据时渲染（showJobbar）；与设置页添加 footer 同惯例锚定窗口底部。
export function JobProgressFooter() {
  const { showJobbar, jobText, progress, pct } = useContext(AppCtx);
  if (!showJobbar) return null;
  return (
    <footer className="flex-none border-t bg-card px-4 py-2.5">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate" title={jobText}>{jobText}</span>
        <span className="tabular-nums">{progress && progress.total > 0 ? pct + '%' : ''}</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress && progress.total > 0 ? pct : 0}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: pct + '%' }} />
      </div>
    </footer>
  );
}