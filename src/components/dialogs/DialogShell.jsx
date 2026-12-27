import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../ui/dialog';

// ---------- Dialog 壳：所有弹窗（无状态映射表条目与有状态组件）统一经此渲染 ----------
// closable=false 禁用关闭按钮并拦截 ESC/外部点击（冲突询问必须做出选择）；
// wide=true 使用加宽内容区（日志/批次明细表格较宽）。

export function DialogShell({ ctx, title, desc, wide, closable = true, footer, children }) {
  return (
    <Dialog open={true} onOpenChange={function (o) { if (!o && closable) ctx.setModal(null); }}>
      <DialogContent
        showClose={closable}
        className={wide ? 'sm:max-w-3xl' : 'sm:max-w-md'}
        onEscapeKeyDown={function (e) { if (!closable) e.preventDefault(); }}
        onPointerDownOutside={function (e) { if (!closable) e.preventDefault(); }}
        onInteractOutside={function (e) { if (!closable) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}