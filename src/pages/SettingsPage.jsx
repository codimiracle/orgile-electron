import { useContext, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/button';
import { AppCtx } from '../app-ctx';
import { SettingsBody } from '../components/settings/SettingsBody';
import { SettingsFooter } from '../components/settings/SettingsFooter';

// ---------- 设置页：独立整页（自带页头，不复用首页 header；主区域自然滚动） ----------
// 交互 State：当前标签 tab 由本页本地持有——路由切换卸载重挂即回到「基本设置」，
// 无需外部显式复位；页头动作区/表体/底部添加栏三处消费同一 tab（props 下行）。
// 其余全部为顶层 DATA 与回调（AppCtx），本页不自建数据副本。

export default function SettingsPage() {
  const ctx = useContext(AppCtx);
  const [tab, setTab] = useState('basic');
  return (
    <div className="flex h-full flex-col">
      <header className="flex-none border-b bg-card">
        <div className="flex items-center gap-2 px-4 py-3">
          <Button
            size="icon"
            variant="outline"
            title="返回首页"
            aria-label="返回首页"
            onClick={ctx.closeSettings}
          >
            <ArrowLeft />
          </Button>
          <h1 className="text-[15px] font-semibold leading-none tracking-tight">设置</h1>
          <div className="flex-1" />
          {/* 恢复默认识别规则：规则页专属动作，置于页头动作区（与恢复全部默认设置并列），仅识别规则标签显示 */}
          {tab === 'rules' ? (
            <Button variant="outline" onClick={ctx.restoreDefaultRules}>恢复默认识别规则</Button>
          ) : null}
          <Button
            variant="outline"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={function () { ctx.setModal({ kind: 'reset-confirm' }); }}
          >恢复全部默认设置</Button>
          <Button onClick={ctx.saveSettings}>保存</Button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-3">
        <SettingsBody tab={tab} onTabChange={setTab} />
      </main>
      <SettingsFooter tab={tab} />
    </div>
  );
}