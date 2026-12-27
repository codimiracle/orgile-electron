import { useContext } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';
import { cn, splitList } from '../../lib/utils';
import { AppCtx } from '../../app-ctx';
import { categoryIssues } from '../../lib/validation';

// ---------- 分类管理标签：分类表格（启用/id/名称/扩展名/关键词/删除） ----------
// 名称列内联校验（categoryIssues）标红 + 行内提示，保存前即标出缺什么；
// 扩展名/关键词为 defaultValue + onBlur 提交（避免逐键 reformat 打断输入）。
export function CategoriesTab() {
  const { draft, patchCategory, deleteCategory } = useContext(AppCtx);
  const cats = draft.categories || [];
  return (
    <div className="pr-2">
      <p className="mb-2 text-xs text-muted-foreground">名称即分类文件夹名；扩展名不区分大小写</p>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[36px]">启用</TableHead>
            <TableHead className="w-[90px]">id</TableHead>
            <TableHead className="w-[130px]">名称</TableHead>
            <TableHead>扩展名（逗号分隔）</TableHead>
            <TableHead>关键词（逗号分隔）</TableHead>
            <TableHead className="w-[50px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cats.map(function (c, idx) {
            const catBad = categoryIssues(c, cats);
            return (
              <TableRow key={c.id} className="hover:bg-transparent">
                <TableCell>
                  <Checkbox
                    checked={c.enabled !== false}
                    onCheckedChange={function (v) { patchCategory(idx, { enabled: v === true }); }}
                  />
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{c.id}</TableCell>
                <TableCell>
                  <Input
                    value={c.name || ''}
                    className={cn('h-8 text-[13px]', catBad && 'border-destructive')}
                    onChange={function (e) { patchCategory(idx, { name: e.target.value }); }}
                  />
                  {catBad ? <p className="mt-1 text-xs text-destructive">{catBad}</p> : null}
                </TableCell>
                <TableCell>
                  <Input
                    defaultValue={(c.extensions || []).join(', ')}
                    className="h-8 text-[13px]"
                    onBlur={function (e) { patchCategory(idx, { extensions: splitList(e.target.value) }); }}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    defaultValue={(c.keywords || []).join(', ')}
                    className="h-8 text-[13px]"
                    onBlur={function (e) { patchCategory(idx, { keywords: splitList(e.target.value) }); }}
                  />
                </TableCell>
                <TableCell>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    disabled={cats.length <= 1}
                    title="删除该分类"
                    aria-label="删除该分类"
                    onClick={function () { deleteCategory(idx); }}
                  ><Trash2 /></Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}