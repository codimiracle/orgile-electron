import { useContext } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { AppCtx } from '../../app-ctx';
import { Notice } from '../Notice';
import { BasicTab } from './BasicTab';
import { CategoriesTab } from './CategoriesTab';
import { RulesTab } from './RulesTab';

// ---------- 设置页主体：三个标签的装配壳（基本设置/分类管理/识别规则） ----------
// tab 是设置页的交互 State，由 SettingsPage 本地持有并经 props 下行；
// 本文件只装配标签结构与保存错误横幅，各标签内容见同目录分文件
// （BasicTab/CategoriesTab/RulesTab，均经 AppCtx 消费草稿 DATA 与回调）。
export function SettingsBody({ tab, onTabChange }) {
  const { draft, saveError } = useContext(AppCtx);
  if (!draft) return null;
  return (
    <div className="space-y-2">
      {saveError ? <Notice tone="error">{saveError}</Notice> : null}
      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="basic">基本设置</TabsTrigger>
          <TabsTrigger value="categories">分类管理</TabsTrigger>
          <TabsTrigger value="rules">识别规则</TabsTrigger>
        </TabsList>

        <TabsContent value="basic"><BasicTab /></TabsContent>
        <TabsContent value="categories"><CategoriesTab /></TabsContent>
        <TabsContent value="rules"><RulesTab /></TabsContent>
      </Tabs>
    </div>
  );
}