import { createContext } from 'react';

// 全局 DATA 注入 Context（单一职责：仅上下文定义）。
// 首页/设置页/弹窗为多消费方，共享顶层 DATA 与回调（Context 注入，避免 prop drilling）；
// 交互 State（Tab 切换、弹窗内瞬态选择等）不在此，归各交互面组件本地持有
// （见 hooks/useAppData.js 头注释）。
export const AppCtx = createContext(null);