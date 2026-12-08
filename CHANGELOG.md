# Changelog

本文件记录 `heybox-emoji` 的功能变化。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

---

## [1.4.1] - 2026-12-08

### Fixed

- `--name --all` 同传时 `--all` 优先，修复此前产出 0 表情空索引页的问题；索引页仍仅 `--all` 产出。
- `val()` 忽略以 `--` 开头的值：`--out --name` 不再把 flag 当目录名、`--sprite --fresh` 不再把 flag 当 URL。
- `manifest.json` 损坏时降级为首次运行 + warning，不再中断整个执行。

### Added

- `parseRules` 容错 `background-position: calc(var(--cube-length) * N)` 系数形式（unitless 标记，collect 阶段还原 px）。

### Changed

- 旧源图清理正则收紧为官方版本号形态 `^cube_emoji[_-]?v?\d+\.png$`，不再误删用户自放的 `cube_emoji_*.png`。
- 格子缓存 `cellAt`：同一格只切一次，校验/网格/names 三处复用。
- 主流程拆分为 `exportGrid` / `exportNames` / `writeManifest` / `writeIndex` 四函数，行为零变化。

---

## [1.4.0] - 2026-12-08

### Changed

- 参数语义重定义为三模式矩阵：无参数仅生成坐标命名表情（不写 `names/`、不生成索引页）；`--names-only` 更名 `--name`（仅中文命名）；`--all` 恢复启用＝坐标 + 中文命名 + 索引页。
- 索引页生成逻辑恢复但仅限 `--all`（含 HTML 转义）；默认模式不再抓主 JS 名称映射，省一次网络请求。

---

## [1.3.1] - 2026-12-08

### Fixed

- `--clean` 防护：`--out` 指向工作目录本身或其祖先时拒绝执行（exit 1），避免 `rmrf` 误删整个工作区。
- `rmrf` 改用 `lstatSync`：symlink 直接 unlink 不跟随，防目录环递归。
- 索引页插值（表情名/版本/雪碧图 URL）统一 HTML 转义，名称含特殊字符不再破页。

### Changed

- 名称提取为空时输出警告（提示官网 JS 格式可能又变），不再静默跳过。
- `--help` EXAMPLES 补 `--clean` 示例。

---

## [1.3.0] - 2026-12-08

### Added

- 新增 `--clean` 参数：纯清理不抓取，递归删除 `_cache/`、输出目录（含 `names/`、`manifest.json`、版本归档）与索引页；源图保留，尊重 `--out`。
- 内置递归删除工具 `rmrf()`（兼容 Node 12，不依赖 `fs.rmSync`）。

---

## [1.2.0] - 2026-12-08

### Added

- 新增 `--names-only` 参数：仅生成中文命名表情（`names/`，另写 `manifest.json`），不写坐标命名中间产物。
- `--names-only` 模式下不生成、也不改动索引页；索引页生成逻辑保持原样（仅默认模式写）。

### Removed

- 移除 `--id` 官方编号命名分支（`emoji_<编号>.png`）及其配套清理/归档正则、索引页编号渲染分支；官方编号仅保留在 `manifest.json` 的 `map` 作对照。

---

## [1.1.0] - 2026-12-08

### Added

- 新增按表情名称导出：自动从主 JS 提取名称映射（编号 → 中文名），额外导出到 `emoji_cube/names/` 目录（如 `流口水.png`、`害羞.png`）。
- 文件名处理：Windows 非法字符替换为 `_`，重名加后缀 `_2`、`_3` 等。
- 每次运行前清空 `names/` 目录，避免旧名称残留。

### Fixed

- 修复名称提取时 heygirl 套系覆盖 cube 同编号的问题：现在只提取 `type:"cube"` 定位的数组变量（`Xbe`，112 项，首项哭泣 11、末项流口水 194）。
- 修复官网新版主 JS 格式变化（冒号后加空格，如 `{ name: "流口水", id: "194" }`）导致名称提取返回空的问题：正则全部加 `\s*` 容错。
- 修复 CSS `background-position` 的 x/y 坐标被误当物理坐标的问题（两者都与物理图像倒序，相当于距右边/底边距离）：双反转换算 `cx = cols - x/unit`、`cy = rows - y/unit` 后，112 个编号与 112 个有内容格子、112 个中文名一一对应（194 流口水 = `cube_r19_c04.png`、62 微笑 = `cube_r06_c02.png`、22 捂脸哭 = `cube_r02_c02.png`）；仅 195、196 指向透明格被跳过。

### Changed

- 行列命名采用雪碧图物理位置（cy=0 → r01，cy=18 → r19），与编号规则严格一致：行 = `⌊N/10⌋`、列 = `N%10`。
- 索引页优先显示表情中文名，无名称时 fallback 到行列号；格子宽度增至 86px 适配中文名。
- 清理逻辑增强：每次运行先删除所有网格和编号命名的旧 png，再重新生成当前模式，避免切换命名策略时残留。

---

## [1.0.0] - 2026-12-08

### Added

- 新增 `--help`，直接打印全部参数说明，不触发抓取。
- 新增版本号识别 `detectVersion()`：取雪碧图文件名最后一段数字，`v37`、`38`、`-v38`、`v37_2x` 都会归一化成 `vNN`。
- 新增版本归档：检测到版本变化时，先把上一版切好的图移到 `emoji_cube/_v<旧版本>/`，再写新图。
- 新增 `.gitignore` 并初始化 Git 仓库，运行时产物（`_cache/`、`emoji_cube/`、索引页、源图）不入库。

### Changed

- **默认输出改为按画面行列命名**：`cube_rXX_cYY.png`（行列从 1 开始、两位补零），全量导出所有有内容的格子，当前 112 张。
- 编号命名降级为可选 `--id`（`emoji_<编号>.png`，88 张）；两种命名互斥，脚本写入前会自动清掉另一种命名的旧文件。
- 源图只保留根目录一份：存在就直接复用（日志标记 `(local)`，不联网），换版本时自动删除旧图；`_cache/` 仅保存首页 HTML 与 CSS。
- 索引页改为按行列渲染，标题显示版本、网格、数量、单格尺寸与源图地址。
- README 全面重写：背景原理、目录结构、快速开始、参数表、编号规律、常见问题、实现要点。

### Removed

- 移除 `--grid` 模式（行列命名成为默认行为，未知参数被静默忽略，旧命令不会报错）。
- 移除 `--all` 与 `_unused/` 目录（改为全量导出后，不再需要单独区分"官方未引用"的格子）。
- 清理项目内的一次性文件：首页快照 `xxx.html`、早期误切产生的 448 张图。

---

## [0.1.0] - 2026-12-08

### Added

- 首版脚本 `heybox-emoji.js`：抓首页 HTML → 找 CSS → 解析 `.hb-emoji-cube_N` 的 `background-position` → 下载雪碧图 → 按编号导出 `emoji_<编号>.png`（88 张）。
- 手写 PNG 解码与 RGBA 编码，零 npm 依赖，规避浏览器 canvas 跨域污染。
- 生成 `emoji_cube_index.html` 预览页。
- 生成 `emoji_cube/manifest.json`，记录版本、雪碧图地址、网格、编号坐标，用于增量对比与 `--sprite` 坐标复用。
- 命令行参数：`--fresh`、`--css`、`--sprite`、`--out`。

### Fixed

- 修正早期按 30px 网格（12×38）猜测切割的错误，改为完全以 CSS 的 `background-position` 与 `background-size` 为准，真实结构为 6 列 × 19 行、每格 60×60（@3x）。
- 校验编号定位：`194` 对应第 2 行第 4 列（流口水），与网页效果一致。
- 文件名补零统一为两位（`cube_r02_c04.png`），与文档一致。
