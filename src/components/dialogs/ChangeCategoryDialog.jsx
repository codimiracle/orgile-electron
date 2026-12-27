import { useState } from 'react';
import { Button } from '../ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { AUTO_VALUE } from '../../lib/constants';
import { DialogShell } from './DialogShell';

// ---------- 修改分类弹窗（有状态组件） ----------
// 分类选择 pick 是弹窗内交互 State（非全局 DATA），由本组件本地持有：
// 初值经 modal.initialPick 播种（App.openChangeCategory 依 overrides 预置），
// 确认时经 ctx.applyCategoryChange(item, pick) 显式回传顶层——顶层不再持有 catPick。
// 有状态弹窗无法用纯映射表表达，故 DialogHost 对本 kind 走 component 分支。

export function ChangeCategoryDialog({ modal, ctx }) {
  const it = modal.item;
  const [pick, setPick] = useState(modal.initialPick);
  const cats = ctx.cfg ? ctx.cfg.categories.filter(function (c) { return c.enabled !== false; }) : [];
  return (
    <DialogShell
      ctx={ctx}
      title="修改分类"
      desc="为该项目选择目标分类，或恢复自动判定。"
      footer={
        <>
          <Button variant="outline" onClick={function () { ctx.setModal(null); }}>取消</Button>
          <Button onClick={function () { ctx.applyCategoryChange(it, pick); }}>确定</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          项目：<b>{it.name}</b>
          <br />
          <span className="text-muted-foreground">当前判定：{it.categoryName}（{it.reason}）</span>
        </p>
        <Select value={pick} onValueChange={setPick}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="恢复自动判定" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AUTO_VALUE}>恢复自动判定</SelectItem>
            {cats.map(function (c) {
              return <SelectItem key={c.id} value={c.id}>{c.name}（{c.id}）</SelectItem>;
            })}
          </SelectContent>
        </Select>
      </div>
    </DialogShell>
  );
}