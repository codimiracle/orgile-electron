import { cn } from '../lib/utils';

// 省略文本：过长的名称/路径单行截断显示省略号，悬停经原生 title Tooltip 展示完整内容。
// 截断仅为视觉层（textContent 保持完整），复制与读屏仍得到全文；
// 沿用本项目按钮 title 的惯例，不引入额外 Tooltip 组件依赖。
export function EllipsisText({ text, className }) {
  if (!text) return null;
  return (
    <span className={cn('block truncate', className)} title={text}>
      {text}
    </span>
  );
}