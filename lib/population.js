'use strict';
/* =====================================================================
   人口資料（data/population.csv）→ 鄉鎮市區、縣市的人口數與人口密度
   密度 = 人口數 ÷ 界線面積（面積由 town / county.geojson 的幾何計算，簡化之前的原始形狀）。
   CSV 可以是任何一種層級，程式會自己彙總（見 README「人口密度」）：
     · 鄉鎮層級：欄位「縣市」「鄉鎮市區」「人口數」
     · 區域別：欄位「區域別」（例如 嘉義縣民雄鄉）「人口數」
     · 村里層級：同上，每個村里一列（會自動加總到鄉鎮）
   檔案有「統計年月」欄位時，只取最新的一個月，避免多個月份被重複加總。
   可用 POPULATION_FILE=/path/file.csv 指定檔案位置；檔案修改後不用重啟。
   ===================================================================== */
const fs = require('fs');
const path = require('path');
const { decodeText, parseCsv } = require('./csv');
const { mulberry32 } = require('./geo');
const boundaries = require('./boundaries');

const FILE = process.env.POPULATION_FILE || path.join(__dirname, '..', 'data', 'population.csv');

// 欄位名稱：你的檔案欄位不同時，在這裡加一個名稱即可（不分大小寫）
const COLS = {
  county: ['縣市', '縣市名稱', 'countyname', 'county'],
  town: ['鄉鎮市區', '鄉鎮市區名稱', 'townname', 'town'],
  site: ['區域別', 'site_id', '行政區'],
  pop: ['人口數', '總人口數', '人口', 'people_total', 'population', 'pop'],
  period: ['統計年月', 'statistic_yyymm', 'statistic_yyy', '年月']
};

const DENSITY_FILE = process.env.COUNTY_DENSITY_FILE || path.join(__dirname, '..', 'data', 'county-density.csv');

const key = (s) => String(s || '').replace(/\s/g, '').replace(/台/g, '臺');

/* ---------- 讀檔（依修改時間快取） ---------- */
let cache = null;

function readFile() {
  const rows = parseCsv(decodeText(fs.readFileSync(FILE)));
  if (rows.length < 2) throw new Error('人口檔沒有資料列');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (names) => head.findIndex((h) => names.includes(h));
  const iC = col(COLS.county), iT = col(COLS.town), iS = col(COLS.site), iP = col(COLS.pop), iY = col(COLS.period);
  if (iP < 0) throw new Error('找不到人口數欄位（欄名需為「人口數」或 people_total 等，見 lib/population.js 的 COLS）');
  if (iS < 0 && iC < 0) throw new Error('找不到區域欄位（需要「縣市」+「鄉鎮市區」，或「區域別」）');

  let body = rows.slice(1).map((r) => ({
    r, pop: Number(String(r[iP] === undefined ? '' : r[iP]).replace(/[,\s]/g, '')), period: iY >= 0 ? String(r[iY] || '').trim() : ''
  })).filter((x) => Number.isFinite(x.pop));

  let period = '';
  if (iY >= 0) {                                         // 只取最新的月份
    const num = (p) => (/^\d+$/.test(p) ? Number(p) : -1);
    period = body.reduce((m, x) => (num(x.period) > num(m) || (num(x.period) === num(m) && x.period > m) ? x.period : m), '');
    body = body.filter((x) => x.period === period);
  }

  const pair = new Map(), site = new Map(), countyOnly = new Map();
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const { r, pop } of body) {
    const c = iC >= 0 ? key(r[iC]) : '', t = iT >= 0 ? key(r[iT]) : '';
    if (iT >= 0) {                                       // 有「縣市」＋「鄉鎮市區」兩欄
      if (c && t) add(pair, c + '|' + t, pop);
      else if (c) add(countyOnly, c, pop);               // 只有縣市的列（縣市小計）
    } else if (iS >= 0) {                                // 只有合併的「區域別」（例如 嘉義縣民雄鄉）
      if (key(r[iS])) add(site, key(r[iS]), pop);
    } else if (c) {
      add(countyOnly, c, pop);
    }
  }
  return { pair, site, countyOnly, period, rows: body.length };
}

function data() {
  let st;
  try { st = fs.statSync(FILE); } catch (e) { cache = null; return null; }
  if (!cache || cache.mtime !== st.mtimeMs) {
    try { cache = { mtime: st.mtimeMs, d: readFile(), error: null }; }
    catch (e) { cache = { mtime: st.mtimeMs, d: null, error: e.message }; console.warn('[population] ' + e.message); }
    if (cache.d) console.log(`[population] 已載入 ${FILE}（${cache.d.rows} 列${cache.d.period ? '，統計年月 ' + cache.d.period : ''}）`);
  }
  return cache;
}

/* ---------- 縣市「公布的人口密度」（data/county-density.csv：縣市,人口密度） ----------
   有公布值的縣市，縣市圖層直接用公布值，不用人口數 ÷ 面積自己算。修改檔案後不用重啟。 */
let densityCache = null;

function officialDensityTable() {
  let st;
  try { st = fs.statSync(DENSITY_FILE); } catch (e) { densityCache = null; return null; }
  if (!densityCache || densityCache.mtime !== st.mtimeMs) {
    const map = new Map();
    let error = null;
    try {
      const rows = parseCsv(decodeText(fs.readFileSync(DENSITY_FILE)));
      const head = rows[0].map((h) => h.trim().toLowerCase());
      const iC = head.findIndex((h) => COLS.county.includes(h)), iD = head.findIndex((h) => ['人口密度', '密度', 'density'].includes(h));
      if (iC < 0 || iD < 0) throw new Error('需要「縣市」與「人口密度」兩個欄位');
      for (const r of rows.slice(1)) {
        const v = Number(String(r[iD] === undefined ? '' : r[iD]).replace(/[,\s]/g, ''));
        if (key(r[iC]) && Number.isFinite(v)) map.set(key(r[iC]), v);
      }
      console.log(`[population] 已載入縣市公布密度 ${map.size} 筆（${DENSITY_FILE}）`);
    } catch (e) { error = e.message; console.warn('[population] 縣市密度檔讀取失敗：' + e.message); }
    densityCache = { mtime: st.mtimeMs, map, error };
  }
  return densityCache.map;
}

/** 公布值檔的狀態：{ exists, error, count } */
function officialDensityStatus() {
  const t = officialDensityTable();
  return { exists: t !== null, error: densityCache ? densityCache.error : null, count: t ? t.size : 0, file: DENSITY_FILE };
}

/** 某縣市的公布人口密度；沒有就回傳 null */
function officialCountyDensity(name) {
  const t = officialDensityTable();
  return t && t.has(key(name)) ? t.get(key(name)) : null;
}

/* ---------- 示意人口（只在示意界線、又沒有人口檔時使用） ---------- */
function demoPop(rec) {
  let h = 0;
  for (const ch of rec.code + rec.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const density = 30 * 10 ** (mulberry32(h)() * 2.8);           // 30 ~ 19,000 人/km²
  return Math.round(density * rec.area_km2);
}

/** 狀態：file（用人口檔）／demo（示意）／missing（沒有檔案）／error（檔案有問題） */
function status() {
  const c = data();
  if (c && c.d) return { mode: 'file', period: c.d.period };
  if (c && c.error) return { mode: 'error', message: c.error };
  return boundaries.isDemo() ? { mode: 'demo' } : { mode: 'missing' };
}

function townPopulation(rec) {
  const st = status();
  if (st.mode === 'demo') return demoPop(rec);
  if (st.mode !== 'file') return null;
  const d = cache.d, c = key(rec.county), t = key(rec.name);
  if (d.pair.has(c + '|' + t)) return d.pair.get(c + '|' + t);
  if (d.site.has(c + t)) return d.site.get(c + t);
  return null;
}

/** 縣市人口 = 該縣市所有鄉鎮人口加總；回傳 { pop, missing（找不到人口的鄉鎮數） } */
function countyPopulation(name) {
  const towns = boundaries.townRecords(name);
  let sum = 0, found = 0;
  for (const t of towns) { const p = townPopulation(t); if (p !== null) { sum += p; found++; } }
  if (found) return { pop: sum, missing: towns.length - found };
  const st = status();
  if (st.mode === 'file' && cache.d.countyOnly.has(key(name))) return { pop: cache.d.countyOnly.get(key(name)), missing: 0 };
  return { pop: null, missing: towns.length };
}

const density = (pop, area) => (pop === null || !(area > 0) ? null : Math.round((pop / area) * 10) / 10);

/** 統一的提示訊息（給 _meta.notice / _meta.info） */
function messages(missing) {
  const st = status(), out = {};
  if (st.mode === 'demo') out.notice = '目前是示意的人口數（非官方），請放入 data/population.csv（見 README）';
  else if (st.mode === 'missing') out.notice = '找不到 data/population.csv，人口與密度顯示為「無資料」（見 README）';
  else if (st.mode === 'error') out.notice = '人口檔讀取失敗：' + st.message;
  else {
    if (st.period) out.info = '統計年月 ' + st.period;
    if (missing) out.notice = `有 ${missing} 個鄉鎮市區在人口檔中找不到（名稱不一致？）`;
  }
  return out;
}

module.exports = { townPopulation, countyPopulation, officialCountyDensity, officialDensityStatus, density, status, messages };
