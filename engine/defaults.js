'use strict';
/**
 * 默认分类规则与应用默认值（唯一事实来源），与 Python 版 orgile/defaults.py 保持一致。
 * 对应需求：F6 默认分类、F7 扩展名映射、F8 文件夹启发式特征、F19 冲突策略、F26 日志保留。
 * 扩展：folder_rules 识别规则（F8 扩展）——游戏/软件文件夹特征不再硬编码，
 * 随配置持久化，可在设置页增删改/启停，并可一键恢复默认。
 */

const CONFIG_VERSION = 1;

// 默认识别规则（folder_rules，F8 扩展）：
// - glob 规则 { type:'glob', pattern, category }：任一直接子项名称匹配 glob → 目标分类；
// - pair 规则 { type:'pair', exe, sibling, category }：exe 模式（必须含 {stem} 占位符）
//   捕获可执行文件词干，兄弟项模式（可含 {stem}）须命中另一子项 → 目标分类。
//   例：{stem}.exe + {stem}_Data → Unity 游戏；{stem}.exe + UnityPlayer.dll 等组合。
// 仅只读探测文件夹的直接子项名称用于判断，不会进入子文件夹内部整理。
const DEFAULT_FOLDER_RULES = [
  { type: 'glob', pattern: '*_data', category: 'game', enabled: true, note: 'Unity：xxx_Data 资源目录' },
  { type: 'glob', pattern: 'unityplayer.dll', category: 'game', enabled: true, note: 'Unity 运行时' },
  { type: 'glob', pattern: 'unitycrashhandler*.exe', category: 'game', enabled: true, note: 'Unity 崩溃处理器' },
  { type: 'glob', pattern: '*.uproject', category: 'game', enabled: true, note: 'Unreal 工程文件' },
  { type: 'glob', pattern: '*.pck', category: 'game', enabled: true, note: 'Godot 资源包' },
  { type: 'glob', pattern: '*.rpa', category: 'game', enabled: true, note: "Ren'Py 资源包" },
  { type: 'glob', pattern: 'renpy*.exe', category: 'game', enabled: true, note: "Ren'Py" },
  { type: 'glob', pattern: 'game.exe', category: 'game', enabled: true, note: 'RPG Maker 等常见游戏可执行文件' },
  { type: 'glob', pattern: '*.rgssad', category: 'game', enabled: true, note: 'RPG Maker 资源包' },
  { type: 'glob', pattern: '*.rgss3a', category: 'game', enabled: true, note: 'RPG Maker 资源包' },
  { type: 'glob', pattern: 'steam_api.dll', category: 'game', enabled: true, note: 'Steam 接口' },
  { type: 'glob', pattern: 'steam_api64.dll', category: 'game', enabled: true, note: 'Steam 接口' },
  { type: 'glob', pattern: 'steam_appid.txt', category: 'game', enabled: true, note: 'Steam AppID' },
  { type: 'pair', exe: '{stem}.exe', sibling: '{stem}_Data', category: 'game', enabled: true, note: 'Unity 游戏：同名 exe 与 _Data 资源目录' },
];

function defaultFolderRules() {
  return JSON.parse(JSON.stringify(DEFAULT_FOLDER_RULES));
}

const DEFAULT_CONFIG = {
  config_version: CONFIG_VERSION,
  // 日志保存位置：appdata = 应用数据目录；target = 所选目录下 .orgile 子目录（F26）
  log_location: 'appdata',
  // 日志保留天数（F26），0 表示不自动清理
  log_retention_days: 30,
  // 冲突策略（F19）：ask = 询问（默认）；rename = 自动重命名（追加 _1、_2）；skip = 跳过
  conflict_policy: 'ask',
  // 扫描后是否自动执行（业务规则 4：默认关闭）
  auto_execute: false,
  // 识别规则（F8 扩展）：文件夹特征判定，可增删改/启停/恢复默认
  folder_rules: DEFAULT_FOLDER_RULES,
  scan: {
    // 是否跳过隐藏/系统文件（F5），默认开启
    skip_hidden: true,
    // 扫描时始终排除的目录名（除分类文件夹自身外，F3）
    excluded_names: ['.orgile'],
  },
  categories: [
    {
      id: 'software',
      name: '软件',
      enabled: true,
      extensions: ['exe', 'msi', 'msix', 'appx', 'iso', 'img', 'dmg', 'apk'],
      keywords: ['软件', '安装包', '安装程序', '程序', 'setup', 'installer', 'install', 'program'],
    },
    {
      id: 'game',
      name: '游戏',
      enabled: true,
      extensions: [],
      keywords: ['游戏', 'game', 'games', 'steam'],
    },
    {
      id: 'video',
      name: '视频',
      enabled: true,
      extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', 'ts', '3gp', 'rmvb', 'rm', 'vob', 'm2ts'],
      keywords: ['视频', '影视', 'movie', 'movies', 'video', 'videos', 'film'],
    },
    {
      id: 'music',
      name: '音乐',
      enabled: true,
      extensions: ['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a', 'wma', 'ape', 'opus', 'aiff', 'aif', 'mid', 'midi'],
      keywords: ['音乐', '歌曲', 'music', 'song', 'songs', '专辑', 'album'],
    },
    {
      id: 'image',
      name: '图片',
      enabled: true,
      extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'tiff', 'tif', 'ico', 'svg', 'heic', 'avif', 'psd', 'cr2', 'nef'],
      keywords: ['图片', '照片', '图像', '壁纸', 'photo', 'photos', 'image', 'images', 'picture', 'pictures', 'wallpaper'],
    },
    {
      id: 'document',
      name: '文档',
      enabled: true,
      extensions: ['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'odt', 'ods', 'odp', 'epub', 'mobi', 'djvu'],
      keywords: ['文档', '资料', '笔记', 'doc', 'docs', 'document', 'documents', 'notes'],
    },
    {
      id: 'archive',
      name: '压缩包',
      enabled: true,
      extensions: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'zst'],
      keywords: ['压缩包', '压缩', '备份', 'archive', 'archives', 'backup'],
    },
    {
      id: 'other',
      name: '其他',
      enabled: true,
      extensions: [],
      keywords: [],
    },
  ],
};

// 文件夹启发式特征（F8）：软件特征文件（可执行文件 / 安装包 / 快捷方式）
const SOFTWARE_FILE_EXTS = ['exe', 'msi', 'lnk'];

module.exports = {
  CONFIG_VERSION,
  DEFAULT_CONFIG,
  DEFAULT_FOLDER_RULES,
  defaultFolderRules,
  SOFTWARE_FILE_EXTS,
};
