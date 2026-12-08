#!/usr/bin/env node
/**
 * 小黑盒（heybox）方块表情雪碧图提取工具 —— 无第三方依赖，仅需 Node。
 *
 * 用法：
 *   node heybox-emoji.js                 # 自动抓取官网最新 CSS + 雪碧图，仅导出坐标命名表情
 *   node heybox-emoji.js --fresh         # 忽略本地缓存，强制重新下载 CSS/图片
 *   node heybox-emoji.js --name          # 仅导出中文命名表情（names/）
 *   node heybox-emoji.js --all           # 坐标命名 + 中文命名 + 索引页
 *   node heybox-emoji.js --sprite <url>  # 只换一张雪碧图（离线补图时用）
 *   node heybox-emoji.js --out <dir>     # 指定输出目录（默认 emoji_cube）
 *
 * 原理：解析 .hb-emoji-cube{background-image:url(...)} 得到当前雪碧图地址，
 *       解析 .hb-emoji-cube_<id>{background-position:Xpx Ypx} 得到「编号 -> 格子」映射，
 *       再把雪碧图按格子裁成单个 PNG。编号映射变了也能自动跟上。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const http = require('http');

const SITE = 'https://www.xiaoheihe.cn/';
const CACHE = '_cache';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

// ---------------- HTTP ----------------
function request(url, headers = {}, depth = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http://') ? http : https;
    const req = lib.get(url, { headers: { 'User-Agent': UA, Referer: SITE, ...headers } }, res => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && depth < 5) {
        res.resume();
        return resolve(request(new URL(res.headers.location, url).href, headers, depth + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' ' + url)); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('timeout ' + url)));
  });
}

async function getText(url, { fresh = false, cacheName } = {}) {
  const file = cacheName ? path.join(CACHE, cacheName) : null;
  if (file && !fresh && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const buf = await request(url);
  const text = buf.toString('utf8');
  if (file) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(file, text); }
  return text;
}

async function getBinary(url, { fresh = false, cacheName } = {}) {
  const file = cacheName ? path.join(CACHE, cacheName) : null;
  if (file && !fresh && fs.existsSync(file)) return fs.readFileSync(file);
  const buf = await request(url);
  if (file) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(file, buf); }
  return buf;
}

// ---------------- PNG 解码 ----------------
function chunkList(buf) {
  const out = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    out.push({ type: buf.toString('ascii', off + 4, off + 8), len, start: off + 8 });
    off += 12 + len;
  }
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** 解码为 RGBA8（支持 colorType 0/2/3/4/6，bitDepth 8，非隔行） */
function decodePNG(buf) {
  const chunks = chunkList(buf);
  const ihdr = chunks.find(c => c.type === 'IHDR');
  const d = ihdr.start;
  const width = buf.readUInt32BE(d), height = buf.readUInt32BE(d + 4);
  const depth = buf[d + 8], colorType = buf[d + 9], interlace = buf[d + 12];
  if (depth !== 8) throw new Error('unsupported bitDepth ' + depth);
  if (interlace !== 0) throw new Error('interlaced PNG not supported');

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error('unsupported colorType ' + colorType);

  const plte = chunks.find(c => c.type === 'PLTE');
  const trns = chunks.find(c => c.type === 'tRNS');
  const palette = [];
  if (colorType === 3) {
    for (let i = 0; i < plte.len / 3; i++) {
      palette.push([
        buf[plte.start + i * 3], buf[plte.start + i * 3 + 1], buf[plte.start + i * 3 + 2],
        trns && i < trns.len ? buf[trns.start + i] : 255
      ]);
    }
  }
  let trnsKey = null;
  if (trns && colorType === 0) trnsKey = [buf.readUInt16BE(trns.start)];
  if (trns && colorType === 2) trnsKey = [buf.readUInt16BE(trns.start), buf.readUInt16BE(trns.start + 2), buf.readUInt16BE(trns.start + 4)];

  const idat = Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => buf.slice(c.start, c.start + c.len)));
  const raw = zlib.inflateSync(idat);

  const bpp = channels;
  const stride = width * bpp;
  const prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  const out = Buffer.alloc(width * height * 4);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const f = raw[p++];
    raw.copy(cur, 0, p, p + stride);
    p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = cur[x];
      if (f === 1) v = (v + a) & 255;
      else if (f === 2) v = (v + b) & 255;
      else if (f === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (f === 4) v = (v + paeth(a, b, c)) & 255;
      else if (f !== 0) throw new Error('bad filter ' + f);
      cur[x] = v;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * bpp;
      if (colorType === 3) {
        const px = palette[cur[s]] || [0, 0, 0, 255];
        out[o] = px[0]; out[o + 1] = px[1]; out[o + 2] = px[2]; out[o + 3] = px[3];
      } else if (colorType === 0 || colorType === 4) {
        const g = cur[s];
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = colorType === 4 ? cur[s + 1] : (trnsKey && g === trnsKey[0] ? 0 : 255);
      } else {
        out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2];
        out[o + 3] = colorType === 6 ? cur[s + 3]
          : (trnsKey && cur[s] === trnsKey[0] && cur[s + 1] === trnsKey[1] && cur[s + 2] === trnsKey[2] ? 0 : 255);
      }
    }
    cur.copy(prev);
  }
  return { width, height, data: out };
}

// ---------------- PNG 编码（RGBA8） ----------------
const CRC = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c; }
  return t;
})();
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, c]);
}
function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------------- 解析小黑盒 CSS ----------------
function stripQuery(u) { return u.replace(/\?.*$/, ''); }

// 从雪碧图地址推断版本号：取文件名里最后一段数字，v37 / 38 / -v37 都认
function detectVersion(url) {
  const name = stripQuery(url).split('/').pop().replace(/\.\w+$/, '');
  const m = name.match(/(?:^|[_\-.])(\d+)$/i) || name.match(/v?(\d+)/i);
  return m ? 'v' + m[1] : 'unknown';
}

function cssSources(html) {
  const urls = new Set();
  for (const m of html.matchAll(/href="([^"]+\.css[^"]*)"/g)) urls.add(m[1].startsWith('//') ? 'https:' + m[1] : m[1]);
  return [...urls];
}

function parseRules(css) {
  const base = (css.match(/\.hb-emoji-cube\{[^}]*\}/) || [])[0] || '';
  const urlM = base.match(/background-image:\s*url\(["']?([^"')]+)["']?\)/);
  const sizeCalc = base.match(/background-size:\s*calc\(var\(--cube-length\)\s*\*\s*(\d+)\)\s*calc\(var\(--cube-length\)\s*\*\s*(\d+)\)/);
  const sizePx = base.match(/background-size:\s*(\d+)px\s+(\d+)px/);
  const map = new Map();
  const re = /\.hb-emoji-cube_(\d+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const bp = m[2].match(/background-position:\s*(-?\d+)px\s+(-?\d+)px/);
    const bc = m[2].match(/background-position:\s*calc\(var\(--cube-length\)\s*\*\s*(-?\d+)\)\s*calc\(var\(--cube-length\)\s*\*\s*(-?\d+)\)/);
    if (bp) map.set(+m[1], { x: +bp[1], y: +bp[2] });
    else if (bc) map.set(+m[1], { x: +bc[1], y: +bc[2], unitless: true });
  }
  return { base, url: urlM && urlM[1], sizeCalc, sizePx, map };
}

async function collect({ fresh, extra = [] }) {
  const html = await getText(SITE, { fresh, cacheName: 'site.html' });
  const sources = [...cssSources(html), ...extra];
  console.log(`found ${sources.length} css files in page`);
  const merged = { map: new Map(), url: null, cols: null, rows: null, unit: null };
  const inline = html.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || [];
  const all = inline.map(s => s.replace(/<\/?style[^>]*>/g, ''));
  for (const href of sources) {
    const css = await getText(href, { fresh, cacheName: path.basename(stripQuery(href)) });
    all.push(css);
  }
  for (const css of all) {
    if (!css.includes('hb-emoji-cube')) continue;
    const r = parseRules(css);
    if (r.url && !merged.url) merged.url = r.url;
    if (r.sizeCalc && !merged.cols) { merged.cols = +r.sizeCalc[1]; merged.rows = +r.sizeCalc[2]; }
    else if (r.sizePx && !merged.cols) { merged.cols = +r.sizePx[1] / 20; merged.rows = +r.sizePx[2] / 20; }
    if (r.sizePx && !merged.unit) merged.unit = +r.sizePx[1] / merged.cols;
    for (const [k, v] of r.map) merged.map.set(k, v);
  }
  return merged;
}

async function collectEmojiNames({ fresh }) {
  const html = await getText(SITE, { fresh, cacheName: 'site.html' });
  const m = html.match(/<script[^>]+src="([^"]+index-[^"]+\.js)"[^>]*>/);
  if (!m) return new Map();
  const jsUrl = m[1].startsWith('//') ? 'https:' + m[1] : m[1];
  const js = await getText(jsUrl, { fresh, cacheName: 'main.js' });
  // 只提取 type:"cube" 对应的数组，避免 heygirl 等同编号套系覆盖（冒号后空格容错，官网 JS 会改格式）
  const typeM = js.match(/type:\s*"cube",\s*list:\s*(\w+)/);
  if (!typeM) return new Map();
  const arrM = js.match(new RegExp(typeM[1] + '\\s*=\\s*\\[([\\s\\S]*?)\\];'));
  if (!arrM) return new Map();
  const items = arrM[1].matchAll(/\{\s*name:\s*"([^"]+)",\s*id:\s*"(\d+)",\s*unicode:\s*"[^"]+"\s*\}/g);
  const map = new Map();
  for (const item of items) {
    map.set(+item[2], item[1]);
  }
  return map;
}

// ---------------- 切割 ----------------
function cut(img, cellW, cellH, cx, cy) {
  const out = Buffer.alloc(cellW * cellH * 4);
  let has = false;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const s = ((cy * cellH + y) * img.width + (cx * cellW + x)) * 4;
      const t = (y * cellW + x) * 4;
      out[t] = img.data[s]; out[t + 1] = img.data[s + 1];
      out[t + 2] = img.data[s + 2]; out[t + 3] = img.data[s + 3];
      if (img.data[s + 3] > 8) has = true;
    }
  }
  return has ? out : null;
}

// ---------------- 清理 ----------------
/** 递归删除文件或目录（兼容 Node 12，不用 fs.rmSync）；symlink 直接 unlink 不跟随，防环 */
function rmrf(p) {
  if (!fs.existsSync(p)) return false;
  const st = fs.lstatSync(p);
  if (st.isDirectory()) {
    for (const f of fs.readdirSync(p)) rmrf(path.join(p, f));
    fs.rmdirSync(p);
  } else fs.unlinkSync(p);
  return true;
}

/** HTML 转义（索引页插值用） */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------- 导出与写盘 ----------------
/** 按物理行列命名导出，返回 gridList（供索引页）；--name 不写网格 */
function exportGrid({ wantGrid, cols, rows, cellW, cellH, outDir, cellAt, coordToName }) {
  const gridList = [];
  if (wantGrid) {
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const cell = cellAt(cx, cy);
      if (!cell) continue;
      const name = `cube_r${String(cy + 1).padStart(2, '0')}_c${String(cx + 1).padStart(2, '0')}.png`;
      fs.writeFileSync(path.join(outDir, name), encodePNG(cellW, cellH, cell));
      gridList.push({ name, cx, cy, emojiName: coordToName.get(`${cx},${cy}`) || null });
    }
  }
  console.log(wantGrid
    ? `exported ${gridList.length} cells -> ${outDir}/ (grid naming)`
    : `grid naming skipped (--name)`);
  return gridList;
}

/** 按中文名导出到 <outDir>/names/（仅 --name/--all） */
function exportNames({ wantNames, emojiNames, exported, outDir, cellW, cellH, cellAt }) {
  if (!(wantNames && emojiNames.size)) return;
  const namesDir = path.join(outDir, 'names');
  fs.mkdirSync(namesDir, { recursive: true });
  // 清空旧文件
  for (const f of fs.readdirSync(namesDir)) {
    if (f.endsWith('.png')) fs.unlinkSync(path.join(namesDir, f));
  }
  const nameList = [];
  for (const { id, cx, cy } of exported) {
    const name = emojiNames.get(id);
    if (!name) continue;
    const cell = cellAt(cx, cy);
    if (!cell) continue;
    // 文件名非法字符处理
    let safeName = name.replace(/[\\/:*?"<>|]/g, '_');
    // 重名处理
    let fileName = safeName + '.png';
    let counter = 2;
    while (nameList.some(n => n.fileName === fileName)) {
      fileName = `${safeName}_${counter}.png`;
      counter++;
    }
    fs.writeFileSync(path.join(namesDir, fileName), encodePNG(cellW, cellH, cell));
    nameList.push({ name, fileName, cx, cy });
  }
  console.log(`exported ${nameList.length} named icons -> ${namesDir}/`);
}

/** 写 manifest.json 台账 */
function writeManifest({ manifestPath, version, spriteUrl, cols, rows, cellW, cellH, gridUnit, exported }) {
  fs.writeFileSync(manifestPath, JSON.stringify({
    version, spriteUrl, cols, rows, cellW, cellH, unit: gridUnit,
    ids: exported.map(e => e.id),
    map: Object.fromEntries(exported.map(e => [e.id, [e.cx, e.cy]])),
    updatedAt: new Date().toISOString()
  }, null, 1));
}

/** 索引页：仅 --all 生成；优先显示表情名称，无名称时 fallback 到行列号 */
function writeIndex({ outDir, version, spriteUrl, cols, rows, cellW, cellH, gridList }) {
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(version)} 方块表情</title>
<style>body{font:13px/1.4 system-ui;margin:16px}
.g{display:flex;flex-wrap:wrap;gap:6px}
.i{width:86px;text-align:center;border:1px solid #eee;border-radius:6px;padding:4px}
.i img{width:40px;height:40px;image-rendering:pixelated}
.i b{display:block;font-size:12px;color:#333;word-break:break-all}
.i s{display:block;font-size:11px;color:#999;text-decoration:none}</style>
<h3>${esc(version)}（${rows}行x${cols}列，${gridList.length} 个，每格 ${cellW}×${cellH}）<br><small>${esc(spriteUrl)}</small></h3><div class="g">` +
    gridList.map(o => {
      const label = o.emojiName || `r${o.cy + 1}c${o.cx + 1}`;
      return `<div class="i"><img src="${path.basename(outDir)}/${o.name}" alt=""><b>${esc(label)}</b><s>${o.emojiName ? `r${o.cy + 1}c${o.cx + 1}` : o.name.replace('.png', '')}</s></div>`;
    }).join('') +
    `</div>`;
  const indexPath = outDir + '_index.html';
  fs.writeFileSync(indexPath, html);
  console.log('index:', indexPath);
}

// ---------------- 主流程 ----------------
(async () => {
  const argv = process.argv.slice(2);
  const flag = n => argv.includes('--' + n);
  const val = n => { const i = argv.indexOf('--' + n); const v = i >= 0 ? argv[i + 1] : null; return v && !v.startsWith('--') ? v : null; };
  const fresh = flag('fresh');
  const allMode = flag('all');
  const nameMode = flag('name') && !allMode; // 同传时 --all 优先，保证索引页非空
  const wantNames = nameMode || allMode;
  const wantGrid = !nameMode;
  const wantIndex = allMode;
  const outDir = val('out') || 'emoji_cube';

  if (flag('help')) {
    console.log(`heybox-emoji - extract heybox emoji sprites into PNG files

USAGE
  node heybox-emoji.js [options]

OPTIONS
  (none)          fetch page css -> newest sprite, export grid only (cube_r01_c01.png), 112 cells
  --name          export Chinese names only (names/); no grid, no index page
  --all           export grid + names + index page
  --clean         remove _cache/, output dir and index page (keep source sprite); no fetch
  --fresh         ignore _cache/ and download everything again
  --css <url>     also parse this css file (use when the page link is missing)
  --sprite <url>  skip css, use this sprite url; id map reused from manifest.json
  --out <dir>     output directory (default emoji_cube)
  --help          show this text

EXAMPLES
  node heybox-emoji.js
  node heybox-emoji.js --name
  node heybox-emoji.js --all
  node heybox-emoji.js --clean`);
    return;
  }

  // --clean：纯清理，不抓取；删缓存、表情产物、索引页，源图保留
  if (flag('clean')) {
    // 防护：--out 指向工作目录本身或其祖先时拒绝执行，避免误删整个工作区
    const rel = path.relative(path.resolve(outDir), process.cwd());
    if (rel === '' || !rel.startsWith('..')) {
      console.error(`ERROR: --out "${outDir}" is the working directory or its parent, refuse to clean`);
      process.exit(1);
    }
    const targets = [CACHE, outDir, outDir + '_index.html'];
    const done = targets.filter(rmrf);
    console.log(done.length ? `clean: removed ${done.join(', ')}` : 'clean: nothing to remove');
    return;
  }

  let spriteUrl = val('sprite');
  let mapping = new Map();
  let cols = null, rows = null, gridUnitCss = null;

  // --sprite 模式没给 CSS 时，复用上次 manifest 里记录的坐标
  const manifestPath = path.join(outDir, 'manifest.json');
  let prevManifest = null;
  if (fs.existsSync(manifestPath)) {
    try { prevManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
    catch (e) { console.log(`warning: manifest.json unreadable (${e.message}), treated as first run`); }
  }

  if (!spriteUrl) {
    const r = await collect({ fresh, extra: val('css') ? [val('css')] : [] });
    if (!r.url) throw new Error('未在页面 CSS 中找到 .hb-emoji-cube 的 background-image，可用 --sprite 手动指定');
    spriteUrl = r.url;
    mapping = r.map;
    cols = r.cols; rows = r.rows;
    gridUnitCss = r.unit;
    // CSS background-position 的 x/y 与物理图像倒序（相当于距右边/底边距离），转成物理坐标
    // 转换后编号规则成立：行 = ⌊N/10⌋、列 = N%10（194 → r19_c04，62 → r06_c02）
    const u = r.unit || 20;
    for (const pos of mapping.values()) {
      if (pos.unitless) { pos.x *= u; pos.y *= u; } // calc 系数形式先还原成 px
      pos.x = (cols - Math.round(pos.x / u)) * u;
      pos.y = (rows - Math.round(pos.y / u)) * u;
    }
    console.log(`sprite: ${spriteUrl}`);
    console.log(`css rules: ${mapping.size}, grid: ${cols}x${rows}, unit: ${gridUnitCss}`);
  } else if (prevManifest && prevManifest.map) {
    for (const [id, [cx, cy]] of Object.entries(prevManifest.map)) mapping.set(+id, { x: cx * (prevManifest.unit || 20), y: cy * (prevManifest.unit || 20) });
    gridUnitCss = prevManifest.unit || 20;
    console.log(`sprite(manual): ${spriteUrl}, reused ${mapping.size} rules from last manifest`);
  }

  // 收集表情名称映射（编号 → 中文名）；仅 --name/--all 需要，默认模式不抓主 JS
  const emojiNames = wantNames ? await collectEmojiNames({ fresh }) : new Map();
  if (wantNames) console.log(emojiNames.size ? `emoji names: ${emojiNames.size}` : 'emoji names: 0 (main js format changed? names/ skipped)');

  const version = detectVersion(spriteUrl);
  const imgFile = path.basename(stripQuery(spriteUrl));
  // 源图放根目录且只留最新一份：存在就复用（--fresh 时强制重下），有新版本时旧图自动删除
  const reuseLocal = !fresh && fs.existsSync(imgFile);
  const buf = reuseLocal ? fs.readFileSync(imgFile) : await getBinary(spriteUrl);
  for (const f of fs.readdirSync('.')) {
    if (f !== imgFile && /^cube_emoji[_-]?v?\d+\.png$/i.test(f)) fs.unlinkSync(f);
  }
  // _cache/ 不再存源图，早期遗留的副本一并清掉，避免同一张图存两处
  if (fs.existsSync(CACHE)) {
    for (const f of fs.readdirSync(CACHE)) {
      if (/^cube_emoji[_-]?v?\d+\.png$/i.test(f)) fs.unlinkSync(path.join(CACHE, f));
    }
  }
  if (!reuseLocal) fs.writeFileSync(imgFile, buf);
  const img = decodePNG(buf);
  console.log(`image: ${imgFile} ${img.width}x${img.height}, version: ${version}${reuseLocal ? ' (local)' : ''}`);

  if (!cols) { cols = 6; rows = Math.round(img.height / (img.width / 6)); }
  const cellW = Math.round(img.width / cols);
  const cellH = Math.round(img.height / rows);
  // CSS 里 background-position 的单位（通常是 20px），没有则按“图片是 3 倍图”兜底
  const gridUnit = gridUnitCss || Math.round(cellW / 3);

  // 格子缓存：同一格只切一次，校验/网格/names 三处复用
  const cellCache = new Map();
  const cellAt = (cx, cy) => {
    const k = cx + ',' + cy;
    if (!cellCache.has(k)) cellCache.set(k, cut(img, cellW, cellH, cx, cy));
    return cellCache.get(k);
  };

  // 编号 -> 格子（CSS 里的 px 系数 / 逻辑格大小，取整）
  fs.mkdirSync(outDir, { recursive: true });

  // 版本变化时，把上一版切好的图归档到 <out>/_v<旧版本>/，避免被新图覆盖丢失
  if (prevManifest && prevManifest.version && prevManifest.version !== version) {
    const archiveDir = path.join(outDir, '_' + prevManifest.version);
    fs.mkdirSync(archiveDir, { recursive: true });
    let moved = 0;
    for (const f of fs.readdirSync(outDir)) {
      if (!/^cube_r\d+_c\d+\.png$/.test(f)) continue;
      fs.renameSync(path.join(outDir, f), path.join(archiveDir, f));
      moved++;
    }
    if (moved) console.log(`archived ${moved} files -> ${archiveDir}/ (${prevManifest.version})`);
  }

  // 清掉旧产物：删除所有网格命名的 png，随后重新生成当前模式
  for (const f of fs.readdirSync(outDir)) {
    if (/^cube_r\d+_c\d+\.png$/.test(f)) {
      fs.unlinkSync(path.join(outDir, f));
    }
  }
  const exported = [];
  const ids = [...mapping.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const { x, y } = mapping.get(id);
    const cx = Math.round(x / gridUnit), cy = Math.round(y / gridUnit);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
    const cell = cellAt(cx, cy);
    if (!cell) continue;
    exported.push({ id, cx, cy });
  }

  // 建立雪碧图坐标 → 表情名称映射，供索引页用
  const coordToName = new Map();
  if (wantIndex) for (const e of exported) {
    const n = emojiNames.get(e.id);
    if (n) coordToName.set(`${e.cx},${e.cy}`, n);
  }

  // 按雪碧图物理行列命名（cy=0 → r01，cy=18 → r19，不做反转）
  const gridList = exportGrid({ wantGrid, cols, rows, cellW, cellH, outDir, cellAt, coordToName });

  // 按名称导出到 <outDir>/names/
  exportNames({ wantNames, emojiNames, exported, outDir, cellW, cellH, cellAt });

  // 与上次对比，输出增量
  if (prevManifest) {
    const before = new Set(prevManifest.ids);
    const now = new Set(exported.map(e => e.id));
    const added = [...now].filter(i => !before.has(i));
    const removed = [...before].filter(i => !now.has(i));
    console.log(`diff vs ${prevManifest.version}: +${added.length} [${added.join(',')}] -${removed.length} [${removed.join(',')}]`);
  }
  writeManifest({ manifestPath, version, spriteUrl, cols, rows, cellW, cellH, gridUnit, exported });

  // 索引页：仅 --all 生成
  if (wantIndex) writeIndex({ outDir, version, spriteUrl, cols, rows, cellW, cellH, gridList });
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
