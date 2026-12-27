import { Notice } from '../Notice';

// ---------- 首页扫描提示区：扫描错误 / 隐藏属性降级 / 排除目录 ----------
// 单一数据源 scan（经 props 下行，无副作用）；无 scan 或无提示时不渲染。
export function ScanNotices({ scan }) {
  if (!scan) return null;
  return (
    <div className="mb-2.5 flex flex-col gap-1.5">
      {(scan.errors || []).map(function (err, i) {
        return <Notice key={'e' + i} tone="error">扫描错误：{err}</Notice>;
      })}
      {scan.hiddenQueryFailed ? (
        <Notice tone="warn">
          无法查询 Windows 隐藏/系统属性（环境限制）。隐藏项已按“名称以点号开头”规则判断，带隐藏属性的普通名称项目可能被包含。
        </Notice>
      ) : null}
      {(scan.excluded || []).length > 0 ? (
        <Notice tone="warn">
          已排除分类文件夹与内置目录：{scan.excluded.slice(0, 10).join('、')}{scan.excluded.length > 10 ? ' 等' : ''}
        </Notice>
      ) : null}
    </div>
  );
}