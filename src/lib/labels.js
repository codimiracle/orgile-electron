// 界面展示文案映射（单一职责：枚举值 → 中文标签，不含逻辑）

export function conflictPolicyLabel(policy) {
  return policy === 'rename' ? '自动重命名' : policy === 'skip' ? '跳过' : '逐项询问';
}