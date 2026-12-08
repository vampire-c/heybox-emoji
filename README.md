# heybox-emoji

把小黑盒（heybox）网页小表情的**雪碧图**自动抓下来，按网格切成一个个 PNG 的小工具。

纯 Node 实现，**不依赖任何 npm 包**，复制到任意有 Node 的机器上就能跑。

版本变化与功能迭代见 [CHANGELOG.md](CHANGELOG.md)。

---

## 1. 背景：小黑盒的表情是怎么画出来的

网页上那坨

```html
<button class="emoji-box__module-emoji-item" name="流口水">
  <span class="hb-emoji-cube hb-emoji-cube_194"></span>
</button>
```

里面没有 `<img>`，表情全靠 CSS 背景图：

```css
.hb-emoji-cube {
  width: var(--cube-length);
  height: var(--cube-length);
  background-image: url(https://imgheybox.max-c.com/heybox_web/emoji/cube/cube_emoji_v37.png);
  background-size: calc(var(--cube-length) * 6) calc(var(--cube-length) * 19);
}
.hb-emoji-cube_194 {
  background-position: calc(var(--cube-length) * 3) calc(var(--cube-length) * 1);
}
```

也就是说：

- 一整张 `cube_emoji_v37.png` 是全套表情，按 **6 列 × 19 行** 网格排列；
- 每个 `.hb-emoji-cube_<编号>` 只负责“把图挪到正确格子”；
- `background-position` 的两个系数是 CSS 偏移坐标（与物理图像倒序，见第 5 节），乘以 `--cube-length` 得到偏移量。

所以提取的关键不是猜顺序，而是**读 CSS**：编号 → 坐标的对应关系，只有 CSS 说了算。

当前这张图 `360 × 1140`，每格 `60 × 60`（网页用 20~30px 显示，属于 3 倍高清图）。

---

## 2. 目录结构

```
heybox-emoji.js            主脚本（抓取 + 解析 + 切图 + 索引 + 增量对比）
cube_emoji_v37.png         源图（唯一一份，换版本时旧图自动删除）
emoji_cube/
  cube_r01_c01.png ...     按“第几行第几列”命名（当前 112 个）
  names/                   按表情名称命名（如 流口水.png，当前 112 个）
  manifest.json            版本、雪碧图地址、网格、官方编号→坐标对照表
  _v36/                    上一版归档（版本号变化时自动生成，可随时删除）
emoji_cube_index.html      表情预览页，浏览器直接打开（仅 --all 生成）
_cache/                    下载缓存（首页 HTML、各 CSS、主 JS），自动生成，可随时删除
```

源图只在根目录存一份（`cube_emoji_v37.png`），存在就直接复用、不联网；加 `--fresh` 或换版本时才会重新下载，旧版本源图自动删除。切好的旧图不受影响，仍在 `emoji_cube/_v<旧版本>/` 里。

文件一律按**雪碧图物理行列**命名（`cube_r行_c列.png`，行列都从 1 开始、两位补零），与编号规则一致（行 = `⌊N/10⌋`、列 = `N%10`，如 194 → `cube_r19_c04.png`）。编号信息只保存在 `manifest.json` 的 `map` 里作对照。索引页仅 `--all` 生成，优先显示表情中文名，无名称时 fallback 到行列号。

每次运行会先清掉旧的网格命名 png，再重新生成当前模式，避免残留。

三种导出模式：无参数仅生成坐标命名表情；`--name` 仅生成中文命名表情（`names/`）；`--all` 生成坐标 + 中文命名 + 索引页（索引页仅 `--all` 产出；`--name --all` 同传时 `--all` 优先）。所有模式都写 `manifest.json`。

加 `--clean` 则一键清理：删除 `_cache/`、输出目录（含 `names/`、`manifest.json`、归档）和索引页，不抓取不切图；源图保留，下次运行照常复用。尊重 `--out` 指定的输出目录；若 `--out` 指向工作目录本身或其父级则拒绝执行，防误删。

---

## 3. 快速开始

环境要求：

- Node.js 12 以上（建议 14 / 16 / 18 LTS），Windows / macOS / Linux 均可
- 无需 `npm install`，脚本只用 Node 内置模块（`https` / `fs` / `path` / `zlib`）
- 能直连 `www.xiaoheihe.cn` 以及 `static.max-c.com`、`imgheybox.max-c.com`；脚本用的是 Node 自带 `https`，**不会走系统代理**
- 对当前目录有写权限，首次运行约占用 2~3 MB（缓存 + 图片 + 切出来的 PNG）

```bat
node heybox-emoji.js
```

正常输出：

```
found 1 css files in page
sprite: https://imgheybox.max-c.com/heybox_web/emoji/cube/cube_emoji_v37.png
css rules: 114, grid: 6x19, unit: 20
image: cube_emoji_v37.png 360x1140, version: v37 (local)
exported 112 cells -> emoji_cube/ (grid naming)
```

第二次运行起会多一行 `diff vs v37: +0 [] -0 []` 增量对比。用 `--all` 运行后双击 `emoji_cube_index.html` 检查效果。

### 参数

| 参数 | 说明 |
|---|---|
| 无参数 | 走完整流程：抓首页 → 找 CSS → 发现最新雪碧图 → 按行列命名切出全部有内容的格子（不写中文名、不生成索引页） |
| `--name` | 仅生成中文命名表情（`names/`），不写坐标命名、不生成索引页 |
| `--all` | 生成坐标命名 + 中文命名表情 + 索引页 |
| `--clean` | 纯清理不抓取：删除 `_cache/`、输出目录（表情产物）、索引页；源图保留 |
| `--fresh` | 忽略缓存和本地源图，强制重新下载首页、CSS 和图片 |
| `--css <URL>` | 首页里找不到表情样式时，手动指定 CSS 地址 |
| `--sprite <URL>` | 只换雪碧图，编号坐标沿用上次 `manifest.json` |
| `--out <目录>` | 自定义输出目录（默认 `emoji_cube`） |
| `--help` | 打印参数说明 |

### 表情名称

`--name`/`--all` 下脚本会自动从主 JS 里提取表情名称映射（编号 → 中文名），导出到 `emoji_cube/names/` 目录，文件名就是表情名称（如 `流口水.png`、`害羞.png`）；默认模式不抓主 JS。

- 自动提取：从官网主 JS 里解析 `{ name: "流口水", id: "194", unicode: "e02f" }` 这类数据（只取 `type:"cube"` 定位的数组，冒号后有无空格都容错）
- 文件名处理：Windows 非法字符（`\ / : * ? " < > |`）替换为 `_`
- 重名处理：加后缀 `_2`、`_3` 等
- 每次运行前清空 `names/` 目录，避免旧名称残留

当前 112 个有效编号全部有中文名；仅 `195, 196` 指向透明格（r19c05/r19c06）被跳过。

### 用 Git 管理

项目自带 `.gitignore`：`_cache/`、`emoji_cube/`、`*_index.html`、`cube_emoji_v*.png` 都不入库 —— 它们都能用一条命令重建。想把切好的表情一起版本化，删掉 `.gitignore` 里 `emoji_cube/` 和 `*_index.html` 两行即可。

---

## 4. 小黑盒更新之后怎么办

重新跑一次 `node heybox-emoji.js` 就行，脚本会自己适应：

- **换版本号**（v37 → v38）：从 CSS 的 `background-image` 读出新地址，不用改代码；
- **新增表情**：新出现的 `.hb-emoji-cube_<id>` 规则会被自动收进来，`diff` 行会打印新增的编号；
- **编号换位置 / 网格变化**：一切以 `background-position` 和 `background-size` 为准，不会错位；
- **旧版自动归档**：发现版本号变化时，先把上一次切好的图挪到 `emoji_cube/_v<旧版本>/`（如 `_v36/`），再写新图，不用手动备份；
- **版本号识别**：取雪碧图文件名里最后一段数字，`cube_emoji_v38.png`、`cube_emoji_38.png`、`cube_emoji-v38.png` 都认成 v38；源图在根目录只保留最新一份，换版本时旧图自动删除。

`emoji_cube/manifest.json` 会记录本次的版本、地址、网格和全部坐标，下次运行时拿来对比，就能知道小黑盒这次加了什么、删了什么。

> 实测：官方 CDN 只保留最近几个版本（v34 已经 404），所以 `emoji_cube/_v37/` 这类本地归档可能是旧版本唯一的副本。

---

## 5. 编号规律（仅供理解，实际以 CSS 为准）

当前规则下，编号 `N` 在**雪碧图里的物理位置**（即文件名行列）是：

- 行 = `⌊N / 10⌋`，列 = `N % 10`（行列都从 1 开始数）

例如 `194` → 第 19 行第 4 列 = 流口水 → `cube_r19_c04.png`；`22` → 第 2 行第 2 列 = 捂脸哭 → `cube_r02_c02.png`；`62` → 第 6 行第 2 列 = 微笑 → `cube_r06_c02.png`。

注意：CSS `background-position` 的 x/y 坐标都与物理图像倒序（相当于距右边/底边距离），脚本已自动换算成物理坐标：`cx = cols - x/unit`、`cy = rows - y/unit`。

114 条 CSS 规则里只有 `195, 196` 指向透明格（无名称），属占位号，脚本会自动跳过；其余 112 个编号与 112 个有内容的格子、112 个中文名一一对应。

---

## 6. 常见问题

**脚本报“未在页面 CSS 中找到 `.hb-emoji-cube` 的 background-image”**

首页按需加载的 CSS 变了。打开小黑盒页面，按 F12 → Network 筛选 CSS，找到含 `hb-emoji-cube` 的那个文件，把地址传给 `--css`：

```bat
node heybox-emoji.js --css https://static.max-c.com/.../index-xxxxxxxx.css
```

**小黑盒换了 class 命名（不再是 `.hb-emoji-cube_N`）**

改 `heybox-emoji.js` 里 `parseRules()` 的两条正则即可，其余逻辑不用动。

**想处理别的表情套系（猫头、鳄鱼、动漫头像等）**

它们用的是别的 class 前缀和别的雪碧图，但结构相同。照 `parseRules()` 的写法加一套选择器就能一起抓。

**想给图标配中文名**

在真正的小黑盒页面上（表情面板先展开），F12 控制台执行：

```js
[...document.querySelectorAll('button[name] .hb-emoji-cube')]
  .map(el => [
    el.className.match(/hb-emoji-cube_(\d+)/)[1],
    el.closest('button').getAttribute('name')
  ])
  .forEach(([id, name]) => console.log(id, name));
```

拿到 `编号 → 名字` 后，用 `emoji_cube/manifest.json` 里的 `map`（编号 → `[cx, cy]`）就能对应到文件名：

文件叫 `cube_r<行>_c<列>.png`（行列从 1 开始、两位补零，按雪碧图物理位置）。`manifest.json` 的 `map` 存的是物理坐标 `[cx, cy]`（0-based），换算文件名：`行 = cy + 1`、`列 = cx + 1`。例如编号 `194` → `[3, 18]` → `cube_r19_c04.png`。

**能不能直接在浏览器里切**

可以，但雪碧图跨域且 CDN 未给 `Access-Control-Allow-Origin` 时，canvas 会被污染、`toDataURL()` 报错。所以这里改成下载原图在本地解码，不经过 canvas。

---

## 7. 实现要点

- **PNG 解码**：手写的 PNG 解析（IHDR/PLTE/tRNS/IDAT + 5 种行滤波），支持 colorType 0/2/3/4/6、8bit、非隔行，够覆盖 CDN 上常见的调色板图和 RGBA 图；
- **PNG 编码**：输出统一为 RGBA8，保留透明通道；
- **抓取**：走 Node 内置 `https`，带 UA/Referer，跟随 3xx 跳转，按文件名缓存到 `_cache/`；
- **增量**：`manifest.json` 存版本 + 坐标 + 编号集合，用于 diff 和 `--sprite` 兜底。

---

## 8. 声明

仅供学习与个人收藏本地表情用。图片版权归小黑盒及其作者所有，请勿用于商业用途或二次分发。
