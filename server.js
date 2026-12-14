'use strict';
/* =====================================================================
   圖台後端（Node.js ≥ 18，不需要 npm install）
     npm start                → http://localhost:8000
     PORT=9000 npm start      → 改 port
     HOST=0.0.0.0 npm start   → 開放區網（目前沒有登入驗證）
   所有向量資源都由 resources/*.js 的 generate() 即時產生，
   同一份資料可輸出 GeoJSON / CSV / KML。
   ===================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const registry = require('./lib/registry');
const { toCsv, toKml } = require('./lib/formats');
const { HttpError, parseBbox } = require('./lib/geo');
const georef = require('./lib/georef');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8000);
const STATIC = path.join(__dirname, 'static');

const resources = registry.load();
const byId = new Map(resources.map((r) => [r.id, r]));

// 圖片資源（type: 'image'）：啟動時就把定位轉換算好，設定有錯會在這裡直接報出來
for (const r of resources.filter((x) => x.type === 'image')) {
  try { r._image = georef.build(r, STATIC); } catch (e) { throw new Error(`${r._file}（${r.id}）：${e.message}`); }
}

const CTYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
};

/* ---------- 資源描述（給前端；不含 generate 函式） ---------- */
function publicParam(p) {
  return {
    name: p.name, label: p.label || p.name, type: p.type || 'text', default: p.default ?? '',
    min: p.min, max: p.max, step: p.step, placeholder: p.placeholder,
    empty_label: p.empty_label, depends_on: p.depends_on,
    options: typeof p.options === 'function' ? p.options({}) : p.options
  };
}

function publicResource(r) {
  const out = {
    id: r.id, name: r.name, group: r.group || '其他', type: r.type, geometry: r.geometry,
    kind: r.type === 'vector' ? r.geometry : r.type, style: r.style, popup_title: r.popup_title,
    default_on: !!r.default_on, bbox: !!r.bbox, fit: !!r.fit, refresh: r.refresh || 0, params: r.params.filter((p) => !p.visible || p.visible()).map(publicParam)
  };
  if (r.type === 'vector') {
    out.data_url = `/api/resources/${r.id}/geojson`;
    out.downloads = [
      { label: 'GeoJSON', fmt: 'geojson', url: `/api/resources/${r.id}/geojson?download=1` },
      { label: 'CSV', fmt: 'csv', url: `/api/resources/${r.id}/csv` },
      { label: 'KML', fmt: 'kml', url: `/api/resources/${r.id}/kml` }
    ];
  } else if (r.type === 'image') {
    out.source = { url: r.source.url, attribution: r.source.attribution };
    out.image = { mode: r._image.mode, bounds: r._image.bounds, n: r._image.n, mesh: r._image.mesh, info: r._image.info };
  } else {
    out.source = r.source;
  }
  return out;
}

/* ---------- 參數處理：只接受資源宣告過的參數，並依型別轉換與限制範圍 ---------- */
function readParams(r, sp) {
  const params = {};
  for (const def of r.params) {
    const raw = sp.get(def.name);
    const dflt = def.default ?? '';
    if (raw === null || raw === '') { params[def.name] = dflt; continue; }
    if (def.type === 'number') {
      let n = Number(raw);
      if (!Number.isFinite(n)) throw new HttpError(400, `參數 ${def.name} 必須是數字`);
      if (def.min !== undefined) n = Math.max(def.min, n);
      if (def.max !== undefined) n = Math.min(def.max, n);
      params[def.name] = n;
    } else if (def.type === 'select') {
      const opts = typeof def.options === 'function' ? def.options(params) : def.options || [];
      // def.match(raw, opts)：選用，讓「台／臺」這類別名也能對應到正式名稱
      const hit = opts.includes(raw) ? raw : (def.match ? def.match(raw, opts) : undefined);
      params[def.name] = hit !== undefined ? hit : dflt;
    } else {
      params[def.name] = String(raw).trim().slice(0, 50);
    }
  }
  return params;
}

async function runResource(r, sp) {
  const fc = await r.generate({ bbox: parseBbox(sp.get('bbox')), params: readParams(r, sp), now: Date.now() });
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    throw new Error(`資源 ${r.id} 的 generate() 必須回傳 FeatureCollection`);
  }
  fc._meta = Object.assign({ count: fc.features.length }, fc._meta, { generated_at: new Date().toISOString() });
  return fc;
}

/* ---------- 回應工具 ---------- */
function send(res, status, body, ctype, headers) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  res.writeHead(status, Object.assign({ 'Content-Type': ctype, 'Content-Length': buf.length }, headers));
  res.end(buf);
}
const sendJson = (res, status, obj, headers) =>
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8', Object.assign({ 'Cache-Control': 'no-store' }, headers));

/* ---------- 路由 ---------- */
async function handleApi(req, res, url) {
  if (url.pathname === '/api/resources') return sendJson(res, 200, resources.map(publicResource));

  // 連動選單：依目前的參數值（例如 county）取得某個 select 參數的選項（例如 town）
  const om = /^\/api\/resources\/([\w-]+)\/options$/.exec(url.pathname);
  if (om) {
    const r0 = byId.get(om[1]);
    if (!r0) throw new HttpError(404, '找不到資源');
    const def = r0.params.find((p) => p.name === url.searchParams.get('param'));
    if (!def || def.type !== 'select') throw new HttpError(400, '不是有效的 select 參數');
    const params = readParams(r0, url.searchParams);
    return sendJson(res, 200, { options: typeof def.options === 'function' ? def.options(params) : def.options || [] });
  }

  const m = /^\/api\/resources\/([\w-]+)\/(geojson|csv|kml)$/.exec(url.pathname);
  if (!m) throw new HttpError(404, '找不到路徑');
  const r = byId.get(m[1]);
  if (!r || r.type !== 'vector') throw new HttpError(404, '找不到資源');

  const fc = await runResource(r, url.searchParams);
  if (m[2] === 'csv') {
    return send(res, 200, toCsv(fc), 'text/csv; charset=utf-8',
      { 'Content-Disposition': `attachment; filename="${r.id}.csv"`, 'Cache-Control': 'no-store' });
  }
  if (m[2] === 'kml') {
    return send(res, 200, toKml(fc, r.name, r.popup_title), 'application/vnd.google-earth.kml+xml; charset=utf-8',
      { 'Content-Disposition': `attachment; filename="${r.id}.kml"`, 'Cache-Control': 'no-store' });
  }
  const headers = url.searchParams.get('download') ? { 'Content-Disposition': `attachment; filename="${r.id}.geojson"` } : {};
  return sendJson(res, 200, fc, headers);
}

function serveStatic(res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html'; } catch (e) { throw new HttpError(400, '路徑錯誤'); }
  let file = path.resolve(STATIC, rel);
  if (file !== STATIC && !file.startsWith(STATIC + path.sep)) throw new HttpError(404, 'Not found');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'Not found');
  send(res, 200, fs.readFileSync(file), CTYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') throw new HttpError(405, '只支援 GET');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(res, url.pathname);
    console.log(`${req.method} ${req.url}`);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) sendJson(res, status, { error: status === 500 ? `伺服器錯誤：${err.message}` : err.message });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`圖台已啟動： http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}  （共 ${resources.length} 個資源，Ctrl+C 結束）`);
  });
}

module.exports = { server, resources, runResource };
