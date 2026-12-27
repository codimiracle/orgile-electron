import { useContext } from 'react';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { AppCtx } from '../../app-ctx';

// ---------- 基本设置标签：冲突策略/日志位置/保留天数/扫描选项/自动执行/配置文件路径 ----------
// 草稿 DATA 与 patch 回调经 AppCtx 消费（顶层维护，组件只用状态和回调）。
export function BasicTab() {
  const { draft, draftPatch, setDraft, configPath } = useContext(AppCtx);
  return (
    <div className="grid grid-cols-[130px_1fr] items-center gap-x-2.5 gap-y-2 pr-2 text-sm">
      <Label>冲突策略</Label>
      <Select value={draft.conflict_policy || 'ask'} onValueChange={function (v) { draftPatch({ conflict_policy: v }); }}>
        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ask">逐项询问（默认）</SelectItem>
          <SelectItem value="rename">自动重命名（追加 _1、_2…）</SelectItem>
          <SelectItem value="skip">跳过冲突项</SelectItem>
        </SelectContent>
      </Select>

      <Label>日志位置</Label>
      <Select value={draft.log_location || 'appdata'} onValueChange={function (v) { draftPatch({ log_location: v }); }}>
        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="appdata">应用数据目录</SelectItem>
          <SelectItem value="target">所选目录下 .orgile</SelectItem>
        </SelectContent>
      </Select>

      <Label>日志保留天数</Label>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min="0"
          step="1"
          className="w-28"
          value={draft.log_retention_days}
          onChange={function (e) {
            const v = parseInt(e.target.value, 10);
            draftPatch({ log_retention_days: isNaN(v) ? 0 : v });
          }}
        />
        <span className="text-xs text-muted-foreground">0 = 不自动清理</span>
      </div>

      <Label>扫描选项</Label>
      <div className="flex items-center gap-2">
        <Checkbox
          checked={draft.scan ? draft.scan.skip_hidden !== false : true}
          onCheckedChange={function (v) {
            setDraft(function (d) {
              if (!d) return d;
              return Object.assign({}, d, { scan: Object.assign({}, d.scan, { skip_hidden: v === true }) });
            });
          }}
        />
        <span className="text-[13px]">跳过隐藏/系统文件</span>
      </div>

      <Label>自动执行</Label>
      <div className="flex items-center gap-2">
        <Checkbox
          checked={!!draft.auto_execute}
          onCheckedChange={function (v) { draftPatch({ auto_execute: v === true }); }}
        />
        <span className="text-[13px]">扫描后自动弹出执行确认（仍需手动确认）</span>
      </div>

      <Label>配置文件</Label>
      <div className="break-all text-xs text-muted-foreground">{configPath}</div>
    </div>
  );
}