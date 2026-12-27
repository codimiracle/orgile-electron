import { useContext } from 'react';
import { File, Folder } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Card } from '../ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';
import { AppCtx } from '../../app-ctx';
import { EllipsisText } from '../EllipsisText';
import { fmtSize } from '../../lib/utils';

// ---------- 整理预览：按分类分组的卡片列表 ----------
// 每组一张 Card：组头（组级全选 + 计数）+ 条目表格。
// 行级状态：pending 可勾选/可改分类；already（已整理）置灰仅展示。
// groups/unchecked/togglePaths/openChangeCategory 经 AppCtx 消费（顶层 DATA 与回调）。
export function CategoryGroups() {
  const { groups, unchecked, togglePaths, openChangeCategory } = useContext(AppCtx);
  return groups.map(function (g) {
    const pendingList = g.list.filter(function (p) { return p.status === 'pending'; });
    const pendingOn = pendingList.filter(function (p) { return !unchecked.has(p.path); });
    // 组级全选三态：无待移动=禁用；全勾=选中；部分勾=indeterminate
    const gChecked = pendingList.length === 0
      ? false
      : pendingOn.length === pendingList.length
        ? true
        : pendingOn.length > 0 ? 'indeterminate' : false;
    return (
      <Card key={g.cid} className="mb-2.5 overflow-hidden">
        <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm font-medium">
          <Checkbox
            checked={gChecked}
            disabled={pendingList.length === 0}
            onCheckedChange={function (v) {
              togglePaths(pendingList.map(function (p) { return p.path; }), v === true);
            }}
          />
          <span>{g.name}</span>
          <span className="text-xs font-normal text-muted-foreground">
            共 {g.list.length} 项，待移动 {pendingList.length} 项
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[30px]"></TableHead>
              <TableHead>名称</TableHead>
              <TableHead className="w-[90px]">大小</TableHead>
              <TableHead>判定依据</TableHead>
              <TableHead>目标位置</TableHead>
              <TableHead className="w-[120px] text-right"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {g.list.map(function (it) {
              const isPending = it.status === 'pending';
              const on = isPending && !unchecked.has(it.path);
              return (
                <TableRow key={it.path} className={on ? '' : 'opacity-50'}>
                  <TableCell className="text-center">
                    <Checkbox
                      checked={on}
                      disabled={!isPending}
                      onCheckedChange={function (v) { togglePaths([it.path], v === true); }}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex max-w-[340px] items-center gap-1.5">
                      {it.isDir
                        ? <Folder className="size-4 shrink-0 text-muted-foreground" />
                        : <File className="size-4 shrink-0 text-muted-foreground" />}
                      <EllipsisText text={it.name} className="min-w-0 font-bold" />
                      {it.conflict && isPending ? (
                        <Badge className="shrink-0 border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/10">同名冲突</Badge>
                      ) : null}
                      {it.status === 'already' ? (
                        <Badge variant="secondary" className="shrink-0">已整理</Badge>
                      ) : null}
                      {it.manual ? (
                        <Badge variant="outline" className="shrink-0">手动</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{it.isDir ? '' : fmtSize(it.size)}</TableCell>
                  <TableCell className="text-muted-foreground">{it.reason || ''}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {isPending ? <EllipsisText text={it.targetPath} className="max-w-[300px]" /> : ''}
                  </TableCell>
                  <TableCell className="text-right">
                    {isPending ? (
                      <Button size="sm" variant="outline" onClick={function () { openChangeCategory(it); }}>
                        修改分类
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    );
  });
}