import { Button } from '../ui/button';
import { Notice } from '../Notice';
import { ScrollArea } from '../ui/scroll-area';
import { Separator } from '../ui/separator';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';

// ---------- 批次列表（日志弹窗主体）：加载/错误/空/列表四态 ----------
// ctx 为 App 组装的弹窗专用上下文（见 App.jsx dialogCtx）：
// batches/batchesError/logsInfo 是批次数据，showBatchDetail/confirmUndo 是行内动作。

export function LogsBody({ ctx }) {
  const batches = ctx.batches;
  if (batches === null) {
    return (
      <ScrollArea className="max-h-[58vh]">
        <p className="p-1 text-sm text-muted-foreground">正在加载批次列表…</p>
      </ScrollArea>
    );
  }
  if (ctx.batchesError) {
    return (
      <ScrollArea className="max-h-[58vh]">
        <div className="p-1"><Notice tone="error">加载失败：{ctx.batchesError}</Notice></div>
      </ScrollArea>
    );
  }
  if (!batches.length) {
    return (
      <ScrollArea className="max-h-[58vh]">
        <p className="p-1 text-sm text-muted-foreground">暂无批次记录。</p>
      </ScrollArea>
    );
  }
  return (
    <ScrollArea className="max-h-[58vh]">
      <div className="space-y-2 pr-2">
        {ctx.logsInfo ? <p className="text-xs text-muted-foreground">日志目录：{ctx.logsInfo.logDir}</p> : null}
        <Separator />
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>批次</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>目标目录</TableHead>
              <TableHead>开始</TableHead>
              <TableHead>结果（成/跳/败）</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.map(function (b) {
              const statusBits = [];
              if (b.cancelled) statusBits.push('已取消');
              if (!b.hasSummary) statusBits.push('未正常结束');
              return (
                <TableRow key={b.batchId} className="hover:bg-transparent">
                  <TableCell className="text-xs">{b.batchId}</TableCell>
                  <TableCell className="text-xs">{b.kindLabel || b.kind}</TableCell>
                  <TableCell className="max-w-[200px] break-all text-xs">{b.targetDir || ''}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{b.started || ''}</TableCell>
                  <TableCell className="text-xs">{b.moved} / {b.skipped} / {b.failed}</TableCell>
                  <TableCell className="text-xs">{statusBits.length ? statusBits.join('，') : (b.finished || '')}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    <Button size="sm" variant="outline" onClick={function () { ctx.showBatchDetail(b.batchId); }}>明细</Button>{' '}
                    {b.kind === 'move' && b.moved > 0 ? (
                      <Button size="sm" variant="outline" onClick={function () { ctx.confirmUndo(b); }}>撤销</Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </ScrollArea>
  );
}