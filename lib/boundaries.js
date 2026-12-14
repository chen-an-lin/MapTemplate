'use strict';
/* =====================================================================
   行政區界線（縣市、鄉鎮市區）
   資料來源：data/boundaries/county.geojson、town.geojson、village.geojson（放入官方界線檔，見 README）。
   village.geojson 可有可無：沒有的話，介面就不會出現「村里」選單；檔案很大，所以第一次選到村里時才讀取。
   兩個檔案都不存在時，改用「示意界線」，讓功能可以先跑起來（畫面會有警告）。
   可用環境變數改位置：BOUNDARY_DIR=/path/to/dir　簡化程度：SIMPLIFY_DEG=0.0002（度，0 = 不簡化）
   ===================================================================== */
const fs = require('fs');
const path = require('path');
const { circle, feature, simplifyGeometry, areaKm2, bboxOf } = require('./geo');
const repo = require('./repo');

const DIR = process.env.BOUNDARY_DIR || path.join(__dirname, '..', 'data', 'boundaries');
const TOL = process.env.SIMPLIFY_DEG !== undefined ? Number(process.env.SIMPLIFY_DEG) : 0.0002;

// 屬性欄位名稱：你的檔案欄位不同時，在這裡加一個名稱即可（依序嘗試）
const KEYS = {
  countyName: ['COUNTYNAME', 'COUNTY_NAME', 'COUNTY', 'name', 'NAME'],
  townName: ['TOWNNAME', 'TOWN_NAME', 'TOWN', 'name', 'NAME'],
  countyOfTown: ['COUNTYNAME', 'COUNTY_NAME', 'COUNTY'],
  villageName: ['VILLNAME', 'VILLAGE_NAME', 'VILLAGE', 'name', 'NAME'],
  townOfVillage: ['TOWNNAME', 'TOWN_NAME', 'TOWN'],        // 村里檔的「所屬鄉鎮」欄位（不能含 name，否則會抓到村里名）
  villageCode: ['VILLCODE', 'VILLAGE_ID', 'code'],
  countyCode: ['COUNTYCODE', 'COUNTYID', 'code'],
  townCode: ['TOWNCODE', 'TOWNID', 'code']
};

// 只載入指定縣市（逗號分隔），例如 BOUNDARY_COUNTIES=嘉義市,嘉義縣；沒設定就全部載入
const norm = (s) => String(s || '').replace(/台/g, '臺').trim();   // 台／臺 視為相同
const pick = (props, keys) => {
  for (const k of keys) if (props && props[k] !== null && props[k] !== undefined && String(props[k]).trim() !== '') return String(props[k]).trim();
  return '';
};

const ONLY = new Set((process.env.BOUNDARY_COUNTIES || '').split(',').map(norm).filter(Boolean));
const keepCounty = (name) => !ONLY.size || ONLY.has(norm(name));

function readFeatures(file) {
  const obj = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const feats = obj.type === 'FeatureCollection' ? obj.features : obj.type === 'Feature' ? [obj] : [];
  return feats.filter((f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'));
}

/** 補上面積（平方公里，用簡化前的幾何計算）與外框 */
function finish(r, raw) {
  r.area_km2 = areaKm2(raw || r.geometry);
  r.bbox = bboxOf(r.geometry);
  return r;
}

/* ---------- 示意界線（非官方，僅供測試） ---------- */
function demo() {
  const counties = [], towns = [];
  // 嘉義縣：8 個鄉鎮用六邊形示意，縣界取它們的凸包
  const hexes = repo.TOWNS.map((t, i) => ({ name: t.name, geometry: { type: 'Polygon', coordinates: circle(t.center, 3000, 6, 30) }, code: 'D' + (10 + i) }));
  hexes.forEach((h) => towns.push({ level: '鄉鎮市區', name: h.name, county: '嘉義縣', code: h.code, geometry: h.geometry }));
  const pts = [].concat(...hexes.map((h) => h.geometry.coordinates[0])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (arr) => { const h = []; for (const p of arr) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = half(pts).concat(half(pts.slice().reverse()));
  counties.push({ level: '縣市', name: '嘉義縣', county: '嘉義縣', code: 'D10', geometry: { type: 'Polygon', coordinates: [hull.concat([hull[0]])] } });

  // 嘉義市：六邊形切成東、西兩區
  const v = circle([120.45, 23.48], 5000, 6, 0)[0];
  counties.push({ level: '縣市', name: '嘉義市', county: '嘉義市', code: 'D20', geometry: { type: 'Polygon', coordinates: [v.slice(0, 7)] } });
  towns.push({ level: '鄉鎮市區', name: '東區', county: '嘉義市', code: 'D21',
    geometry: { type: 'Polygon', coordinates: [[v[0], v[1], v[2], v[3], v[0]]] } });
  towns.push({ level: '鄉鎮市區', name: '西區', county: '嘉義市', code: 'D22',
    geometry: { type: 'Polygon', coordinates: [[v[3], v[4], v[5], v[0], v[3]]] } });

  // 嘉義縣每個鄉鎮的六邊形再切成兩半，當作示意村里
  const villages = [];
  hexes.forEach((h, i) => {
    const v6 = h.geometry.coordinates[0];
    [['示意一村', [v6[0], v6[1], v6[2], v6[3], v6[0]]], ['示意二村', [v6[3], v6[4], v6[5], v6[0], v6[3]]]].forEach(([name, ring], k) => {
      villages.push({ level: '村里', name, county: '嘉義縣', town: h.name, code: 'DV' + (10 + i) + (k + 1),
                      geometry: { type: 'Polygon', coordinates: [ring] } });
    });
  });
  counties.concat(towns).forEach((r) => finish(r));
  return { counties, towns, villages, demo: true, derivedCounties: false, hasVillage: true };
}

/* ---------- 載入 ---------- */
let cache = null;
function load() {
  if (cache) return cache;
  const cf = path.join(DIR, 'county.geojson'), tf = path.join(DIR, 'town.geojson');
  const hasC = fs.existsSync(cf), hasT = fs.existsSync(tf);
  if (!hasC && !hasT) {
    console.warn('[boundaries] 找不到 data/boundaries/county.geojson 與 town.geojson，目前使用「示意界線」');
    return (cache = demo());
  }
  const simp = (g) => simplifyGeometry(g, TOL);
  const counties = hasC ? readFeatures(cf).map((f) => {
    const name = pick(f.properties, KEYS.countyName);
    return finish({ level: '縣市', name, county: name, code: pick(f.properties, KEYS.countyCode), geometry: simp(f.geometry) }, f.geometry);
  }).filter((r) => r.name && keepCounty(r.county)) : [];
  const towns = hasT ? readFeatures(tf).map((f) => finish({
    level: '鄉鎮市區', name: pick(f.properties, KEYS.townName), county: pick(f.properties, KEYS.countyOfTown),
    code: pick(f.properties, KEYS.townCode), geometry: simp(f.geometry)
  }, f.geometry)).filter((r) => r.name && r.county && keepCounty(r.county)) : [];
  const hasVillage = fs.existsSync(path.join(DIR, 'village.geojson'));
  if (ONLY.size) console.log(`[boundaries] 只載入指定縣市：${[...ONLY].join('、')}`);
  console.log(`[boundaries] 已載入 縣市 ${counties.length} 筆、鄉鎮市區 ${towns.length} 筆；村里檔：${hasVillage ? '有（第一次選到村里時才讀取）' : '無'}`);
  return (cache = { counties, towns, villages: null, demo: false, derivedCounties: !hasC, hasVillage });
}

const byCode = (a, b) => (a.code || '').localeCompare(b.code || '') || a.name.localeCompare(b.name, 'zh-Hant');
const unique = (arr) => [...new Set(arr)];

/** 縣市名稱清單（沒有縣市檔時，從鄉鎮檔推得） */
function counties() {
  const d = load();
  const src = d.counties.length ? d.counties.slice().sort(byCode).map((r) => r.name)
                                : unique(d.towns.slice().sort(byCode).map((r) => r.county));
  return src;
}

function towns(county) {
  if (!county) return [];
  return load().towns.filter((r) => norm(r.county) === norm(county)).sort(byCode).map((r) => r.name);
}

const toFeature = (r) => feature(r.geometry, Object.assign(
  { level: r.level, name: r.name, county: r.county, code: r.code },
  r.area_km2 !== undefined ? { area_km2: Math.round(r.area_km2 * 100) / 100 } : {}));

function countyFeatures(name) {
  const d = load(), n = norm(name);
  const hit = d.counties.filter((r) => norm(r.name) === n);
  // 沒有縣市檔時，用該縣市的鄉鎮界線代替（會看到鄉鎮之間的分界線）
  return (hit.length ? hit : d.derivedCounties ? d.towns.filter((r) => norm(r.county) === n) : []).map(toFeature);
}

function townFeatures(county, town) {
  const c = norm(county), t = norm(town);
  return load().towns.filter((r) => norm(r.county) === c && norm(r.name) === t).map(toFeature);
}

/** 把「台中市」對應成資料裡的「臺中市」；找不到回傳 undefined */
const matchName = (raw, opts) => opts.find((o) => o !== '' && norm(o) === norm(raw));

/** 縣市／鄉鎮市區的完整紀錄：{ name, county, code, geometry（已簡化）, area_km2（簡化前計算）, bbox } */
const countyRecords = () => load().counties;
const townRecords = (county) => {
  const all = load().towns;
  if (!county) return all;
  const c = norm(county);
  return all.filter((r) => norm(r.county) === c);
};

/* ---------- 村里（延遲載入） ---------- */
function villageRecords() {
  const d = load();
  if (!d.villages) {
    const t0 = Date.now();
    d.villages = readFeatures(path.join(DIR, 'village.geojson')).map((f) => {
      const r = { level: '村里', name: pick(f.properties, KEYS.villageName), county: pick(f.properties, KEYS.countyOfTown),
                  town: pick(f.properties, KEYS.townOfVillage), code: pick(f.properties, KEYS.villageCode), geometry: f.geometry };
      r._c = norm(r.county); r._t = norm(r.town); r._n = norm(r.name);   // 事先正規化，查詢時不用重算
      return r;
    }).filter((r) => r.name && r.county && r.town && keepCounty(r.county));
    console.log(`[boundaries] 村里 ${d.villages.length} 筆已載入（${Date.now() - t0} ms）`);
  }
  return d.villages;
}

const hasVillages = () => load().hasVillage;

function villages(county, town) {
  if (!county || !town || !hasVillages()) return [];
  const c = norm(county), t = norm(town);
  return villageRecords().filter((r) => (r._c || norm(r.county)) === c && (r._t || norm(r.town)) === t)
    .sort(byCode).map((r) => r.name);
}

function villageFeatures(county, town, village) {
  if (!county || !town || !village || !hasVillages()) return [];
  const c = norm(county), t = norm(town), v = norm(village);
  return villageRecords()
    .filter((r) => (r._c || norm(r.county)) === c && (r._t || norm(r.town)) === t && (r._n || norm(r.name)) === v)
    .map((r) => toFeature(Object.assign({}, r, { geometry: simplifyGeometry(r.geometry, TOL) })));   // 只簡化被選到的那幾筆
}

const isDemo = () => load().demo;
const isDerived = () => load().derivedCounties;

module.exports = { KEYS, norm, pick, countyRecords, townRecords, counties, towns, villages, countyFeatures, townFeatures, villageFeatures, hasVillages, matchName, isDemo, isDerived, load };
