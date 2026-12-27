import { useContext } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../ui/button';
import { AppCtx } from '../../app-ctx';

// ---------- 设置页底部常驻添加栏 ----------
// 移出表格与滚动主区域（main 之外的 flex-none footer，与首页进度条 footer 同惯例）：
// 任何滚动位置都锚定窗口底部、不覆盖表格行；基本设置标签不渲染。
// tab 是设置页交互 State，由 SettingsPage 持有、经 props 下行。

export function SettingsFooter({ tab }) {
  const { addCategory, addRule } = useContext(AppCtx);
  if (tab === 'categories') {
    return (
      <footer className="flex-none border-t bg-card px-4 py-2">
        <Button size="sm" variant="outline" onClick={addCategory}>
          <Plus />添加分类
        </Button>
      </footer>
    );
  }
  if (tab === 'rules') {
    return (
      <footer className="flex-none border-t bg-card px-4 py-2">
        <Button size="sm" variant="outline" onClick={addRule}>
          <Plus />添加规则
        </Button>
      </footer>
    );
  }
  return null;
}