import { useContext } from 'react';
import { FolderOpen, History, Play, RefreshCw, Settings } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Separator } from '../components/ui/separator';
import { AppCtx } from '../app-ctx';
import { StatCard } from '../components/StatCard';
import { ScanNotices } from '../components/home/ScanNotices';
import { CategoryGroups } from '../components/home/CategoryGroups';
import { JobProgressFooter } from '../components/home/JobProgressFooter';

// ---------- 首页：单行简约 header + 工作流主区域 + 底部进度条 ----------
// 本文件只装配页面骨架（header/统计卡/预览区头/空态）；
// 提示区、分组预览、进度条见 components/home/ 分文件（均经 AppCtx 或 props 取数）。

export default function HomePage() {
  const {
    scan, plan, pendingItems, togglePaths, allChecked, someChecked,
    lastDir, busy, jobRunning, cfg, selectedPaths,
    pickDir, doScan, confirmExecute, cancelJob, openSettings, openLogsPage,
  } = useContext(AppCtx);
  return (
    <div className="flex h-full flex-col">
      {/* 顶部：单行简约 header——目录与工作流操作居左；全局操作（设置/日志）为右端小图标按钮（title+aria-label 可达） */}
      <header className="flex-none border-b bg-card">
        <div className="flex items-center gap-2 px-4 py-3">
          <Input readOnly value={lastDir} placeholder="尚未选择目录" className="flex-1 text-[13px]" />
          <Button onClick={pickDir}>
            <FolderOpen />选择目录…
          </Button>
          <Button
            variant="outline"
            disabled={!lastDir || jobRunning || busy}
            title={lastDir ? '按当前配置重新扫描' : '请先选择目录'}
            onClick={function () { if (lastDir) doScan(lastDir); }}
          >
            <RefreshCw />重新扫描
          </Button>
          <Button
            disabled={jobRunning || busy || !plan || selectedPaths.length === 0}
            title={selectedPaths.length > 0 ? '移动勾选的项目' : '尚无可移动的勾选项'}
            onClick={confirmExecute}
          >
            <Play />执行整理
          </Button>
          {jobRunning ? (
            <Button variant="destructive" onClick={cancelJob}>取消任务</Button>
          ) : null}
          <Separator orientation="vertical" className="mx-1 h-6" />
          <Button
            size="icon"
            variant="outline"
            disabled={!cfg}
            title={cfg ? '设置' : '配置加载中…'}
            aria-label="设置"
            onClick={openSettings}
          >
            <Settings />
          </Button>
          <Button
            size="icon"
            variant="outline"
            title="日志与撤销"
            aria-label="日志与撤销"
            onClick={openLogsPage}
          >
            <History />
          </Button>
        </div>
      </header>

      {/* 主区域：扫描提示 → 统计卡 → 分组预览（或空态引导） */}
      <main className="flex-1 overflow-y-auto p-3">
        <ScanNotices scan={scan} />

        {scan && plan ? (
          <div className="mb-3 flex flex-wrap gap-2.5">
            <StatCard num={scan.count} label="一级项目" />
            <StatCard num={plan.movedCount} label="待移动" tone="accent" />
            <StatCard num={plan.skippedCount} label="已整理/跳过" />
            <StatCard num={plan.conflictCount} label="同名冲突" tone={plan.conflictCount > 0 ? 'warn' : ''} />
            <StatCard num={scan.skippedHidden || 0} label="隐藏跳过" />
            <StatCard num={(scan.excluded || []).length} label="排除目录" />
            <StatCard num={(scan.errors || []).length} label="错误" tone={(scan.errors || []).length > 0 ? 'err' : ''} />
          </div>
        ) : null}

        {plan ? (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight">整理预览（按分类分组）</h2>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="chk-all"
                  checked={allChecked ? true : someChecked ? 'indeterminate' : false}
                  disabled={jobRunning || busy || pendingItems.length === 0}
                  onCheckedChange={function (v) {
                    togglePaths(pendingItems.map(function (p) { return p.path; }), v === true);
                  }}
                />
                <Label htmlFor="chk-all" className="cursor-pointer text-[13px] font-normal text-muted-foreground">
                  全选待移动
                </Label>
              </div>
            </div>
            <CategoryGroups />
          </section>
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
            <FolderOpen className="size-10 text-muted-foreground/50" />
            <div className="space-y-1.5">
              <p className="text-sm font-medium">请选择一个目录开始整理</p>
              <p className="text-sm text-muted-foreground">
                工具仅处理所选目录的<b className="font-medium text-foreground">一级直接子项</b>：文件按扩展名分类，文件夹按识别规则与关键词分类。
              </p>
              <p className="text-xs text-muted-foreground">不会进入子文件夹内部；任何情况下不删除、不覆盖已有文件。</p>
            </div>
            <Button onClick={pickDir}>
              <FolderOpen />选择目录…
            </Button>
          </div>
        )}
      </main>

      <JobProgressFooter />
    </div>
  );
}