import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.jsx';
import './globals.css';

// 构建产物的脚本标签可能被移到 <head>（先于 <div id="root"> 执行），
// 故统一等 DOM 就绪后再挂载；直接用浏览器打开（无 window.orgile）时给出提示。
function mount() {
  const el = document.getElementById('root');
  if (!el) return;
  if (!window.orgile) {
    el.innerHTML = '<div style="padding:48px 24px;text-align:center;color:#b91c1c;font-size:14px">未检测到 window.orgile API：请通过 Electron 启动（在 electron 目录运行 npm start），不要直接在浏览器中打开本页。</div>';
    return;
  }
  // HashRouter：file:// 下 BrowserRouter 的 pushState 不可用，哈希路由兼容
  createRoot(el).render(<HashRouter><App /></HashRouter>);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true });
} else {
  mount();
}
