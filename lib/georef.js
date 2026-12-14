'use strict';
/* =====================================================================
   圖片定位（Georeferencing）：把一張圖片「貼」到地圖上
     bounds  ：[西, 南, 東, 北]，圖片正北朝上、不旋轉（最簡單）
     corners ：四個角的經緯度 [左上, 右上, 右下, 左下]，可旋轉、傾斜、梯形（透視）
     gcps    ：多個控制點 { pixel: [x, y], lnglat: [經度, 緯度] }，用最小平方法求轉換
               method：affine（仿射，≥3 點）、projective（投影，≥4 點）、poly2（二次多項式，≥6 點）
   後端把轉換算好，輸出一張「網格」：圖片上每個格點 → 經緯度，前端只要照網格把圖片切成
   三角形貼上去，不需要知道用的是哪一種轉換。
   運算在 Web Mercator（公尺）上做，和 Leaflet 的地圖投影一致。
   ===================================================================== */
const fs = require('fs');
const path = require('path');

const RM = 6378137;
const toMerc = ([lng, lat]) => [RM * lng * Math.PI / 180, RM * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];
const toLngLat = ([x, y]) => [x / RM * 180 / Math.PI, (2 * Math.atan(Math.exp(y / RM)) - Math.PI / 2) * 180 / Math.PI];
const r7 = (n) => Math.round(n * 1e7) / 1e7;

const MIN_POINTS = { affine: 3, projective: 4, poly2: 6 };
const METHOD_LABEL = { affine: '仿射', projective: '投影', poly2: '二次多項式' };

/* ---------- 線性代數：最小平方（正規方程 + 部分主元高斯消去） ---------- */
function solve(A, b) {
  const n = A.length, M = A.map((row, i) => row.concat(b[i]));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('控制點分布不足以決定轉換（可能共線或重複），請換位置或增加控制點');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function leastSquares(rows, rhs) {
  const n = rows[0].length;
  const AtA = Array.from({ length: n }, () => new Array(n).fill(0));
  const Atb = new Array(n).fill(0);
  rows.forEach((row, k) => {
    for (let i = 0; i < n; i++) {
      Atb[i] += row[i] * rhs[k];
      for (let j = 0; j < n; j++) AtA[i][j] += row[i] * row[j];
    }
  });
  return solve(AtA, Atb);
}

/* ---------- 正規化：讓數值落在 -1 ~ 1 附近，避免多項式運算失準 ---------- */
function normalizer(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const s = Math.max(...pts.map((p) => Math.max(Math.abs(p[0] - cx), Math.abs(p[1] - cy)))) || 1;
  return { fwd: (p) => [(p[0] - cx) / s, (p[1] - cy) / s], inv: (p) => [p[0] * s + cx, p[1] * s + cy] };
}

/* ---------- 求轉換：src（圖片座標）→ dst（Mercator 公尺），回傳 f(src) = dst ---------- */
function fit(method, src, dst) {
  const need = MIN_POINTS[method];
  if (!need) throw new Error(`不支援的 method：${method}（可用 affine / projective / poly2）`);
  if (src.length < need) throw new Error(`${METHOD_LABEL[method]}轉換至少需要 ${need} 個控制點（目前 ${src.length} 個）`);
  const ns = normalizer(src), nd = normalizer(dst);
  const S = src.map(ns.fwd), D = dst.map(nd.fwd);
  let f;
  if (method === 'projective') {
    // X = (a u + b v + c) / (g u + h v + 1)，Y = (d u + e v + f) / (g u + h v + 1)；線性化後一起解 8 個未知數
    const rows = [], rhs = [];
    S.forEach(([u, v], i) => {
      const [X, Y] = D[i];
      rows.push([u, v, 1, 0, 0, 0, -u * X, -v * X]); rhs.push(X);
      rows.push([0, 0, 0, u, v, 1, -u * Y, -v * Y]); rhs.push(Y);
    });
    const [a, b, c, d, e, ff, g, h] = leastSquares(rows, rhs);
    f = ([u, v]) => { const w = g * u + h * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + ff) / w]; };
  } else {
    const terms = method === 'affine'
      ? ([u, v]) => [1, u, v]
      : ([u, v]) => [1, u, v, u * u, u * v, v * v];
    const rows = S.map(terms);
    const cx = leastSquares(rows, D.map((p) => p[0]));
    const cy = leastSquares(rows, D.map((p) => p[1]));
    const dot = (c, t) => c.reduce((s, k, i) => s + k * t[i], 0);
    f = (p) => { const t = terms(p); return [dot(cx, t), dot(cy, t)]; };
  }
  return (p) => nd.inv(f(ns.fwd(p)));
}

/* ---------- 讀圖片尺寸（本機 PNG / JPEG / GIF / SVG；外部網址請在 source.size 指定） ---------- */
function imageSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];      // PNG
  if (buf.toString('ascii', 0, 3) === 'GIF') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];      // GIF
  if (buf[0] === 0xff && buf[1] === 0xd8) {                                                         // JPEG：找 SOF 區段
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + len;
    }
  }
  const head = buf.toString('utf8', 0, 2000);                                                       // SVG
  const w = /<svg[^>]*\swidth="([\d.]+)/.exec(head), h = /<svg[^>]*\sheight="([\d.]+)/.exec(head);
  if (w && h) return [Number(w[1]), Number(h[1])];
  throw new Error('讀不出圖片尺寸，請在 source.size 指定 [寬, 高]（像素）');
}

function sizeOf(src, staticDir) {
  if (src.size) return src.size;
  if (!/^\/(?!\/)/.test(src.url)) throw new Error('外部圖片網址需要在 source.size 指定 [寬, 高]（像素）');
  return imageSize(path.join(staticDir, decodeURIComponent(src.url.split('?')[0])));
}

const checkLngLat = (p, what) => {
  if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 85) {
    throw new Error(`${what} 的經緯度不合法：${JSON.stringify(p)}（格式是 [經度, 緯度]）`);
  }
};

/* ---------- 主函式：依資源設定算出前端要的東西 ---------- */
function build(r, staticDir) {
  const src = r.source;
  if (src.bounds) {
    const [w, s, e, n] = src.bounds;
    checkLngLat([w, s], 'bounds 西南角'); checkLngLat([e, n], 'bounds 東北角');
    if (!(w < e && s < n)) throw new Error('bounds 格式是 [西, 南, 東, 北]');
    return { mode: 'bounds', bounds: [[s, w], [n, e]], info: '範圍定位（正北朝上）', points: [] };
  }

  let method, pairs, info;
  if (src.corners) {
    if (src.corners.length !== 4) throw new Error('corners 要有 4 個點：[左上, 右上, 右下, 左下]');
    src.corners.forEach((p, i) => checkLngLat(p, `corners 第 ${i + 1} 點`));
    method = 'projective';
    pairs = [[0, 0], [1, 0], [1, 1], [0, 1]].map((uv, i) => ({ uv, lnglat: src.corners[i], label: ['左上', '右上', '右下', '左下'][i] }));
    info = '四角點定位';
  } else if (src.gcps) {
    const [W, H] = sizeOf(src, staticDir);
    method = src.method || 'affine';
    pairs = src.gcps.map((g, i) => {
      checkLngLat(g.lnglat, `gcps 第 ${i + 1} 點`);
      return { uv: [g.pixel[0] / W, g.pixel[1] / H], pixel: g.pixel, lnglat: g.lnglat, label: g.name || `P${i + 1}` };
    });
    info = `${pairs.length} 個控制點，${METHOD_LABEL[method] || method}轉換`;
  } else {
    throw new Error('image 資源的 source 需要 bounds、corners 或 gcps 其中一種');
  }

  const f = fit(method, pairs.map((p) => p.uv), pairs.map((p) => toMerc(p.lnglat)));

  // 每個控制點的殘差（地面公尺；Mercator 公尺 × cos(緯度) 才是實際距離）
  const points = pairs.map((p) => {
    const m = toMerc(p.lnglat), q = f(p.uv);
    const res = Math.hypot(q[0] - m[0], q[1] - m[1]) * Math.cos(p.lnglat[1] * Math.PI / 180);
    return { label: p.label, pixel: p.pixel, lnglat: p.lnglat, predicted: toLngLat(q).map(r7), residual_m: Math.round(res * 100) / 100 };
  });
  if (src.gcps && pairs.length > MIN_POINTS[method]) {
    const rms = Math.sqrt(points.reduce((s, p) => s + p.residual_m ** 2, 0) / points.length);
    info += `，RMS 誤差 ${rms.toFixed(1)} 公尺`;
  }

  // 網格：仿射只要 1×1（直線保持直線），其他轉換切細一點讓曲面/透視平順
  const n = method === 'affine' ? 1 : (src.mesh || 16);
  const mesh = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) mesh.push(toLngLat(f([i / n, j / n])).map(r7));
  return { mode: 'mesh', n, mesh, info, points };
}

module.exports = { build, fit, toMerc, toLngLat, MIN_POINTS };
