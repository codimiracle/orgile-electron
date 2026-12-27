import * as React from 'react';
import { Button } from '../ui/button';
import { ScrollArea } from '../ui/scroll-area';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';
import { Notice } from '../Notice';
import { conflictPolicyLabel } from '../../lib/labels';
import { LogsBody } from './LogsBody';
import { ChangeCategoryDialog } from './ChangeCategoryDialog';

// ---------- 弹窗内容映射表：kind → 定义 ----------
// 取代 App.jsx 原 ~230 行 if/else 链：每个 kind 一个自包含定义条目。
// 壳行为开关（缺省可关闭、窄幅）：
//   closable=false 禁用关闭按钮与 ESC/外部点击（冲突询问必须做出选择）；
//   wide=true 使用加宽DialogContent（日志/批次明细表格较宽）。
// 两种定义形态：
//   render(modal, ctx) 返回 { title, desc, body, footer }——无状态弹窗，壳由 DialogHost 渲染；
//   component——有状态弹窗（交互 State 组件本地持有），自行经 DialogShell 渲染完整弹窗。
// ctx 为 App 组装的 DATA+回调切片（见 hooks/useAppData.js dataCtx）。

export const DIALOG_DEFS = {
  error: {
    render: function (modal, ctx) {
      return {
        title: modal.title,
        desc: '操作未能完成，请查看以下信息。',
        body: <Notice tone="error">{modal.message}</Notice>,
        footer: <Button onClick={function () { ctx.setModal(null); }}>知道了</Button>,
      };
    },
  },

  'execute-confirm': {
    render: function (modal, ctx) {
      return {
        title: '确认执行整理',
        desc: '将把勾选的项目移动到对应分类文件夹。',
        body: (
          <div className="space-y-2 text-sm">
            <p>目标目录：<b className="break-all">{ctx.plan ? ctx.plan.targetDir : ''}</b></p>
            <p>将移动 <b>{ctx.selectedPaths.length}</b> 个项目到对应分类文件夹。</p>
            {ctx.conflictN > 0 ? (
              <Notice tone="warn">
                其中 <b>{ctx.conflictN}</b> 项与目标位置已有项目同名，将按冲突策略处理（当前：{ctx.cfg ? conflictPolicyLabel(ctx.cfg.conflict_policy) : ''}）。任何情况下不会覆盖或删除已有文件。
              </Notice>
            ) : null}
          </div>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={function () { ctx.setModal(null); }}>取消</Button>
            <Button onClick={function () { ctx.setModal(null); ctx.runExecute(ctx.selectedPaths); }}>执行</Button>
          </React.Fragment>
        ),
      };
    },
  },

  conflict: {
    closable: false,
    render: function (modal, ctx) {
      const info = modal.info;
      return {
        title: info.kind === 'undo' ? '撤销冲突' : '移动冲突',
        desc: info.message || '',
        body: (
          <div className="space-y-2 text-sm">
            <p>{info.message}</p>
            <p className="text-xs text-muted-foreground">项目：<b className="text-foreground">{info.name}</b></p>
            {info.kind === 'move' ? (
              <p className="break-all text-xs text-muted-foreground">原位置：{info.src}<br />目标位置：{info.dst}</p>
            ) : (
              <p className="break-all text-xs text-muted-foreground">待恢复文件：{info.dst}</p>
            )}
          </div>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={function () { ctx.setModal(null); window.orgile.resolveConflict(info.id, 'rename'); }}>
              重命名（追加 _1、_2…）
            </Button>
            <Button variant="outline" onClick={function () { ctx.setModal(null); window.orgile.resolveConflict(info.id, 'skip'); }}>
              跳过此项
            </Button>
            <Button variant="destructive" onClick={function () { ctx.setModal(null); window.orgile.resolveConflict(info.id, 'abort'); }}>
              取消任务
            </Button>
          </React.Fragment>
        ),
      };
    },
  },

  'job-result': {
    render: function (modal, ctx) {
      const result = modal.result;
      const isMove = modal.isMove;
      const okN = isMove ? result.movedCount : result.restoredCount;
      const failed = result.failed || [];
      return {
        title: isMove ? '执行完成' : '撤销完成',
        desc: '任务已结束，结果如下。',
        body: (
          <div className="space-y-2 text-sm">
            {result.cancelled ? (
              <Notice tone="warn">任务被取消，尚未处理的项目保留在原位置。</Notice>
            ) : null}
            <p>
              {isMove ? '成功移动 ' : '成功恢复 '}<b>{okN}</b> 项；跳过 <b>{result.skippedCount}</b> 项；失败 <b>{failed.length}</b> 项。
            </p>
            <p className="text-xs text-muted-foreground">批次：{result.batchId}</p>
            {failed.length > 0 ? (
              <div className="break-all text-xs text-destructive">
                {failed.slice(0, 20).map(function (f, i) {
                  return <div key={i}>✖ {f.path}：{f.error}</div>;
                })}
                {failed.length > 20 ? <div>…… 其余 {failed.length - 20} 项见日志</div> : null}
              </div>
            ) : null}
          </div>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={ctx.openLogsExternal}>打开活动日志</Button>
            <Button onClick={function () { ctx.setModal(null); }}>关闭</Button>
          </React.Fragment>
        ),
      };
    },
  },

  // 有状态弹窗：分类选择 pick 为交互 State，由组件本地持有（见 ChangeCategoryDialog.jsx）
  'change-category': { component: ChangeCategoryDialog },

  'reset-confirm': {
    render: function (modal, ctx) {
      return {
        title: '恢复全部默认设置',
        desc: '请确认此操作。',
        body: (
          <p className="text-sm">
            将把<b>全部设置</b>（含分类与识别规则）恢复为默认值并保存。确定继续？
          </p>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={function () { ctx.setModal(null); }}>取消</Button>
            <Button variant="destructive" onClick={ctx.resetAll}>确定恢复</Button>
          </React.Fragment>
        ),
      };
    },
  },

  logs: {
    wide: true,
    render: function (modal, ctx) {
      return {
        title: '日志与撤销',
        desc: '批次记录查看与撤销操作。',
        body: <LogsBody ctx={ctx} />,
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={ctx.openLogsExternal}>打开活动日志</Button>
            <Button onClick={function () { ctx.setModal(null); }}>关闭</Button>
          </React.Fragment>
        ),
      };
    },
  },

  'batch-detail': {
    wide: true,
    render: function (modal, ctx) {
      return {
        title: '批次明细',
        desc: '批次 ' + modal.batchId + ' 的记录明细。',
        body: (
          <ScrollArea className="max-h-[60vh]">
            <div className="space-y-2 pr-2 text-sm">
              <p className="text-xs text-muted-foreground">{modal.batchId}，共 {modal.recs.length} 条记录</p>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>#</TableHead>
                    <TableHead>时间</TableHead>
                    <TableHead>原路径</TableHead>
                    <TableHead>目标路径</TableHead>
                    <TableHead>结果</TableHead>
                    <TableHead>错误</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modal.recs.map(function (r, i) {
                    return (
                      <TableRow key={i} className="hover:bg-transparent">
                        <TableCell className="text-xs">{r.seq}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs">{r.time}</TableCell>
                        <TableCell className="max-w-[220px] break-all text-xs">{r.src}</TableCell>
                        <TableCell className="max-w-[220px] break-all text-xs">{r.dst}</TableCell>
                        <TableCell className="text-xs">{r.status}</TableCell>
                        <TableCell className="max-w-[160px] break-all text-xs text-destructive">{r.error || ''}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </ScrollArea>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={ctx.openLogsPage}>返回</Button>
            <Button onClick={function () { ctx.setModal(null); }}>关闭</Button>
          </React.Fragment>
        ),
      };
    },
  },

  'undo-confirm': {
    render: function (modal, ctx) {
      const b = modal.batch;
      return {
        title: '撤销批次',
        desc: '请确认撤销操作。',
        body: (
          <div className="space-y-2 text-sm">
            <p>
              将把批次 <b>{b.batchId}</b> 中成功移动的 <b>{b.moved}</b> 个项目移回原位置（逆序、不覆盖；原位置被占用时按冲突策略处理）。
            </p>
            <p className="text-xs text-muted-foreground">目标目录：{b.targetDir || ''}</p>
          </div>
        ),
        footer: (
          <React.Fragment>
            <Button variant="outline" onClick={ctx.openLogsPage}>取消</Button>
            <Button onClick={function () { const id = b.batchId; ctx.setModal(null); ctx.runUndo(id); }}>开始撤销</Button>
          </React.Fragment>
        ),
      };
    },
  },
};