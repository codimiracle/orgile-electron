import { useContext } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';
import { cn } from '../../lib/utils';
import { AppCtx } from '../../app-ctx';
import { ruleIssues } from '../../lib/validation';

// ---------- 识别规则标签：规则表格（启用/类型/模式/目标分类/说明/删除） ----------
// 模式列按类型分形：glob 单输入框；pair 双输入框（exe + 兄弟项）。
// 内联校验（ruleIssues）按出错字段标红对应输入框 + 行内提示；空列表显示降级说明。
export function RulesTab() {
  const { draft, patchRule, setRuleType, deleteRule } = useContext(AppCtx);
  const cats = draft.categories || [];
  const rules = Array.isArray(draft.folder_rules) ? draft.folder_rules : [];
  return (
    <div className="pr-2">
      <p className="mb-2 text-xs text-muted-foreground">
        {'文件夹特征判定：glob 按子项名称匹配；pair 为同名干配对，如 {stem}.exe + {stem}_Data → 游戏'}
      </p>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[36px]">启用</TableHead>
            <TableHead className="w-[80px]">类型</TableHead>
            <TableHead>模式</TableHead>
            <TableHead className="w-[130px]">目标分类</TableHead>
            <TableHead className="w-[140px]">说明</TableHead>
            <TableHead className="w-[50px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rules.map(function (r, idx) {
            const isPair = r.type === 'pair';
            const bad = ruleIssues(r);
            const patternBad = !!bad && !isPair;
            const exeBad = !!bad && isPair && bad.indexOf('sibling') < 0;
            const siblingBad = !!bad && isPair && bad.indexOf('sibling') >= 0;
            return (
              <TableRow key={idx} className="hover:bg-transparent">
                <TableCell>
                  <Checkbox
                    checked={r.enabled !== false}
                    onCheckedChange={function (v) { patchRule(idx, { enabled: v === true }); }}
                  />
                </TableCell>
                <TableCell>
                  <Select value={isPair ? 'pair' : 'glob'} onValueChange={function (v) { setRuleType(idx, v); }}>
                    <SelectTrigger className="h-8 w-[76px] text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="glob">glob</SelectItem>
                      <SelectItem value="pair">pair</SelectItem>
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  {isPair ? (
                    <div className="flex gap-1">
                      <Input
                        className={cn('h-8 text-[13px]', exeBad && 'border-destructive')}
                        placeholder="exe 模式（含 {stem}）"
                        value={r.exe || ''}
                        onChange={function (e) { patchRule(idx, { exe: e.target.value }); }}
                      />
                      <Input
                        className={cn('h-8 text-[13px]', siblingBad && 'border-destructive')}
                        placeholder="兄弟项模式（可含 {stem}）"
                        value={r.sibling || ''}
                        onChange={function (e) { patchRule(idx, { sibling: e.target.value }); }}
                      />
                    </div>
                  ) : (
                    <Input
                      className={cn('h-8 text-[13px]', patternBad && 'border-destructive')}
                      placeholder="如 *_data、unityplayer.dll、*.pck"
                      value={r.pattern || ''}
                      onChange={function (e) { patchRule(idx, { pattern: e.target.value }); }}
                    />
                  )}
                  {bad ? <p className="mt-1 text-xs text-destructive">{bad}</p> : null}
                </TableCell>
                <TableCell>
                  <Select value={r.category} onValueChange={function (v) { patchRule(idx, { category: v }); }}>
                    <SelectTrigger className="h-8 text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {cats.map(function (c) {
                        return <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>;
                      })}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Input
                    className="h-8 text-[13px]"
                    value={r.note || ''}
                    onChange={function (e) { patchRule(idx, { note: e.target.value }); }}
                  />
                </TableCell>
                <TableCell>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    title="删除该规则"
                    aria-label="删除该规则"
                    onClick={function () { deleteRule(idx); }}
                  ><Trash2 /></Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {rules.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">（暂无识别规则：文件夹将只按名称关键词与软件特征判定）</p>
      ) : null}
    </div>
  );
}