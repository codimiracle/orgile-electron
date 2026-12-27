// 分类/规则内联校验（单一职责：设置草稿的咨询层校验）。
// 镜像引擎 config.js 的必填与非法项检查：
// 保存前即在行内标出缺什么，避免「新增→保存→被整单校验拒绝」的死路；引擎仍是最终裁决。
const ILLEGAL_NAME_RE = /[<>:"/\\|?*]/;

export function categoryIssues(c, allCats) {
  if (!c) return '分类缺失';
  const name = String(c.name || '').trim();
  if (!name) return '名称（文件夹名）不能为空';
  if (ILLEGAL_NAME_RE.test(name)) return '名称含非法字符 < > : " / \\ | ? *';
  const dup = allCats.some(function (o) {
    return o !== c && String(o.name || '').trim().toLowerCase() === name.toLowerCase();
  });
  if (dup) return '分类名称重复';
  return null;
}

export function ruleIssues(r) {
  if (!r) return '规则缺失';
  if (r.type === 'pair') {
    const exe = String(r.exe || '').trim();
    const sibling = String(r.sibling || '').trim();
    if (!exe) return 'pair exe 模式不能为空';
    if (exe.indexOf('{stem}') < 0) return 'pair exe 模式必须包含 {stem} 占位符';
    if (!sibling) return 'pair 兄弟项模式不能为空';
    return null;
  }
  const pattern = String(r.pattern || '').trim();
  if (!pattern) return 'glob 模式不能为空';
  if (pattern.indexOf('{stem}') >= 0) return 'glob 模式不能包含 {stem}（同名配对请用 pair）';
  return null;
}