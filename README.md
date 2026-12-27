# 一级目录自动整理工具（Orgile）—— Electron 桌面版

基于 Electron 33 的桌面应用：选择一个目录后，自动识别该目录下的一级子文件与子文件夹，
按“软件、游戏、视频、音乐、图片、文档、压缩包、其他”等分类建立文件夹并移动归类。
支持预览、手动调整分类、冲突处理、执行撤销与批次日志；不联网，不删除、不覆盖已有文件。

内置 **识别规则管理（folder_rules）**：文件夹的游戏/软件特征不再硬编码，
随配置持久化，可在设置页增删改、启停、恢复默认，支持“同名干配对”规则
（如目录内同时存在“名称.exe”与“名称_Data”即判定为 Unity 游戏）。

批次日志为 JSONL + CSV 双格式、逐条即时落盘：异常退出后仍可依据批次记录完整撤销。

## 界面截图

![整理预览：扫描统计卡片与按分类分组预览](docs/ui-preview.png)

![设置页：基本设置](docs/ui-settings.png)

![设置页：识别规则管理（folder_rules）](docs/ui-rules.png)

## 快速开始

环境要求：Node.js 18+（开发与测试使用 Node 24）。

    npm install --ignore-scripts --registry=https://registry.npmmirror.com
    node fetch-electron-binary.js     # 下载 Electron 二进制（含 SHA256 校验，可重复执行）

若 fetch 脚本未自动解压（部分环境限制脚本派生），手动解压：

    将 fetch 脚本下载的 zip（缓存目录以脚本顶部 CACHE 常量为准，
    可用 ELECTRON_CACHE 环境变量指定）解压到 node_modules\electron\dist，
    并在 node_modules\electron\path.txt 写入 electron.exe

启动与运行：

    npm run build:web                 # 构建渲染层（Vite → dist/，IIFE 单文件产物）
    npm start                         # 构建 + 图形界面（electron .）
    node cli.js scan 目录             # 仅扫描并打印整理方案
    node cli.js run 目录 --yes --conflict skip    # 扫描并执行
    node cli.js logs 目录             # 查看批次日志
    node cli.js undo 目录 --yes       # 撤销最近一次整理

公共选项：--config 配置文件路径（默认应用数据目录下的 config.json）。

## 测试与验收

    node tests/engine.test.js         # 引擎单元测试（44 项；沙箱内请直接运行文件，
                                      #   node --test tests/ 会派生子进程，部分沙箱受限）
    node tests/renderer.test.js       # 渲染层功能测试（17 项，jsdom + IPC 模拟；
                                      #   加载真实构建产物，需先 npm run build:web）
    node tests/acceptance.js          # 验收测试 AC1-AC8，刷新 docs/验收测试记录.md
    node_modules\electron\dist\electron.exe . --smoke
                                      # GUI 冒烟自检：窗口加载、preload/IPC 往返、
                                      #   渲染层 DOM（[data-testid="app-ready"]）、
                                      #   扫描视图与设置页截图，随后自动退出；
                                      #   结果见 docs/smoke-result.json 与 docs/smoke-*.png
                                      #   注意：受限沙箱无法启动 Electron（Chromium IPC 被拒），
                                      #   需在正常桌面环境或完整权限下运行

## 识别规则（folder_rules）

配置项 folder_rules 为规则列表，每条规则二选一：

- glob 规则：{ type: "glob", pattern: "*.pck", category: "game", enabled: true }
  —— 文件夹任一直接子项名称匹配 glob（星号通配、不区分大小写）即命中。
- pair 规则：{ type: "pair", exe: "{stem}.exe", sibling: "{stem}_Data", category: "game" }
  —— exe 模式（必须含 {stem} 占位符）命中的文件捕获词干，
  sibling 模式（可含 {stem}）须命中另一子项才命中。
  例：{stem}.exe + {stem}_Data → Unity 游戏；{stem}.exe + UnityPlayer.dll 亦可。

设置页“识别规则管理”区可增删改/启停/恢复默认；默认为 13 条 glob 特征
（Unity/Unreal/Godot/Ren'Py/RPG Maker/Steam）+ 1 条 Unity 配对规则。
规则目标分类必须为已存在的分类；游戏层规则优先级高于软件特征与扩展名。

## 项目结构

    main.js                     Electron 主进程（窗口、IPC、任务执行、冲突询问；组织者：装配与分发）
    smoke.js                    GUI 冒烟自检（--smoke：preload/IPC/DOM 验证 + 截图，结果写 docs/）
    preload.js                  contextBridge 暴露 window.orgile API
    cli.js                      命令行入口（scan/run/undo/logs）
    fetch-electron-binary.js    Electron 二进制下载与校验
    LICENSE                     MIT 许可全文
    .gitignore                  本目录自足忽略规则（node_modules/缓存/构建产物/探针截图）
    engine/
      defaults.js               默认分类、默认识别规则（唯一事实来源）
      config.js                 配置加载/校验/持久化（含 folder_rules 校验）
      scanner.js                一级目录扫描（隐藏文件、排除规则、降级策略）
      classifier.js             分类引擎（扩展名 + folder_rules 识别规则）
      planner.js                整理方案生成（预览、冲突检测、统计）
      executor.js               执行移动（进度、取消、失败隔离）
      undo.js                   撤销
      logstore.js               批次记录与活动日志（JSONL/CSV，逐条即时落盘）
      paths.js                  应用数据目录
    index.html                      Vite 入口（含 CSP meta）
    vite.config.mjs                 Vite 构建：base './'、IIFE 单文件、
                                    #   经典 script 改写插件（file:// 不允许 ES module）
    tailwind.config.cjs             Tailwind v3 + shadcn 主题映射
    postcss.config.cjs              PostCSS（tailwindcss + autoprefixer）
    src/
      main.jsx                      React 入口
      App.jsx                       顶层装配层（只装配路由/弹窗宿主/自检钩子，无视图与状态逻辑；
                                    #   暴露 window.__orgile 供冒烟自检）
      globals.css                   Tailwind 指令 + shadcn 主题 CSS 变量（浅色）
      app-ctx.js                    AppCtx：全局 DATA 注入 Context（仅上下文定义）
      lib/utils.js                  cn / fmtSize / splitList
      lib/constants.js              AUTO_VALUE（“恢复自动判定”哨兵值）
      lib/labels.js                 conflictPolicyLabel（枚举值→中文标签）
      lib/validation.js             分类/规则内联校验（咨询层，镜像引擎 config.js）
      hooks/useAppData.js           顶层 DATA 容器：全局共用 DATA 与回调（交互 State 不在此，
                                    #   归交互面组件本地持有；组件只消费 dataCtx）
      components/Notice.jsx         统一反馈横幅（基于 shadcn Alert）
      components/StatCard.jsx       首页统计卡片
      components/EllipsisText.jsx   长名称/路径单行省略 + 原生 title Tooltip
      components/home/              首页子组件：ScanNotices（扫描提示区）/
                                    #   CategoryGroups（分组预览卡片）/ JobProgressFooter（进度条）
      components/ui/                vendored shadcn/ui 组件 13 个
                                    #   （alert/badge/button/card/checkbox/dialog/input/
                                    #    label/scroll-area/select/separator/table/tabs）
      components/dialogs/           DialogHost（kind 分发）+ DialogShell（壳）+ dialogDefs
                                    #   （kind→定义映射表）+ LogsBody（批次列表）
                                    #   + ChangeCategoryDialog（有状态：pick 本地持有）
      components/settings/          SettingsBody（装配壳，tab 经 props）+ BasicTab/CategoriesTab/
                                    #   RulesTab（每标签一文件）+ SettingsFooter（底部添加栏）
      pages/                        HomePage（首页）/ SettingsPage（设置整页，tab 本地 State），
                                    #   HashRouter 路由
    dist/                           Vite 构建产物（main.js 加载此目录；勿手改）
    tests/
      engine.test.js            引擎单元测试（44 项）
      renderer.test.js          渲染层功能测试（17 项，jsdom；弹窗映射表 9/9 kind 全覆盖）
      acceptance.js             验收测试（AC1-AC8）
    docs/
      验收测试记录.md           由 acceptance.js 生成
      smoke-result.json         冒烟自检结果
      smoke-*.png               冒烟截图
      ui-*.png                  界面截图（README 配图，无头 Chrome 探针重生成）

## 许可

MIT License（package.json 声明 `"license": "MIT"`；全文见本目录 LICENSE）。

## 版本

v1.0.0 —— 功能覆盖目录扫描、分类预览、手动调整、冲突处理、执行、撤销、
日志与设置管理，并内置识别规则管理（folder_rules）。

渲染层为 React 19 + shadcn/ui（Radix 原语 + Tailwind v3 + Vite 8/Rolldown 构建）；
产物为 IIFE 单文件（兼容 file:// 直接打开）；另有 tests/renderer.test.js（jsdom 功能测试）。
