import { DIALOG_DEFS } from './dialogDefs';
import { DialogShell } from './DialogShell';

// ---------- 弹窗宿主 ----------
// 按 modal.kind 查 DIALOG_DEFS 映射表（dialogDefs.jsx）分发：
// - 无状态弹窗：def.render(modal, ctx) 返回 { title, desc, body, footer }，经 DialogShell 渲染；
// - 有状态弹窗（def.component）：交互 State 由组件本地持有（如修改分类的 pick），
//   组件自行经 DialogShell 渲染完整弹窗；
// 本文件只负责分发与无状态壳渲染，不含业务内容。
// 未知 kind 不渲染（防御分支，全部 kind 均由 App 内部组装，正常不会到达）。

export function DialogHost({ modal, ctx }) {
  if (!modal) return null;
  const def = DIALOG_DEFS[modal.kind];
  if (!def) return null;
  if (def.component) {
    const Comp = def.component;
    return <Comp modal={modal} ctx={ctx} />;
  }
  const closable = def.closable !== false;
  const parts = def.render(modal, ctx);
  return (
    <DialogShell
      ctx={ctx}
      title={parts.title}
      desc={parts.desc}
      wide={def.wide}
      closable={closable}
      footer={parts.footer}
    >
      {parts.body}
    </DialogShell>
  );
}