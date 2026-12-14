'use strict';
/* =====================================================================
   把界線檔裁成只留指定縣市，檔案會小很多、載入也快：
     npm run filter-boundaries -- 嘉義市
     npm run filter-boundaries -- 嘉義市 嘉義縣
   會處理 data/boundaries/ 內的 county / town / village.geojson（沒有的檔案會略過）。

   預設就地覆蓋，覆蓋前會先把原始完整檔備份到 data/boundaries/_backup/（只備份一次）。
   之後想改留別的縣市，再執行一次即可，會從備份的完整檔重新裁。

   選項：
     --in 資料夾        來源資料夾（預設 data/boundaries）
     --out 資料夾       輸出到別的資料夾，不動原檔、不備份
     --precision 位數   座標小數位數（預設 6，約 0.1 公尺；5 約 1 公尺）
     --simplify 度      順便簡化界線（例如 0.0002 約 20 公尺；預設 0 = 不簡化）
   ===================================================================== */
const fs = require('fs');
const path = require('path');
const { KEYS, norm, pick } = require('../lib/boundaries');
const { simplifyGeometry } = require('../lib/geo');

const usage = () => {
  console.log('用法：npm run filter-boundaries -- 縣市名稱 [縣市名稱 …] [--in 資料夾] [--out 資料夾] [--precision 6] [--simplify 0.0002]');
  console.log('例如：npm run filter-boundaries -- 嘉義市');
};

const args = process.argv.slice(2);
const names = [];
let inDir = path.join(__dirname, '..', 'data', 'boundaries'), outDir = null, precision = 6, simplify = 0;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--in') inDir = path.resolve(args[++i]);
  else if (a === '--out') outDir = path.resolve(args[++i]);
  else if (a === '--precision') precision = Number(args[++i]);
  else if (a === '--simplify') simplify = Number(args[++i]);
  else if (a === '-h' || a === '--help') { usage(); process.exit(0); }
  else names.push(a);
}
if (!names.length) { usage(); process.exit(1); }
if (!Number.isInteger(precision) || precision < 3 || precision > 8) { console.log('--precision 請填 3 到 8 的整數'); process.exit(1); }
if (!(simplify >= 0)) { console.log('--simplify 請填 0 或正數（單位：度）'); process.exit(1); }

const want = new Set(names.map(norm));
const backupDir = path.join(inDir, '_backup');
const size = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const k = 10 ** precision;
const round = (c) => (typeof c[0] === 'number' ? c.slice(0, 2).map((n) => Math.round(n * k) / k) : c.map(round));

let wroteAny = false;
for (const level of ['county', 'town', 'village']) {
  const file = path.join(inDir, level + '.geojson');
  const backup = path.join(backupDir, level + '.geojson');
  const source = !outDir && fs.existsSync(backup) ? backup : file;     // 已備份過：從完整的原始檔重新裁
  if (!fs.existsSync(source)) { console.log(`${level}.geojson：找不到，略過`); continue; }

  const raw = fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, '');
  const obj = JSON.parse(raw);
  const feats = (obj.type === 'FeatureCollection' ? obj.features : obj.type === 'Feature' ? [obj] : []).filter((f) => f && f.geometry);
  const keys = level === 'county' ? KEYS.countyName : KEYS.countyOfTown;
  const countyOf = (f) => pick(f.properties, keys);

  const kept = feats.filter((f) => want.has(norm(countyOf(f))));
  if (!kept.length) {
    const all = [...new Set(feats.map(countyOf).filter(Boolean))];
    console.log(`${level}.geojson：沒有符合 ${names.join('、')} 的資料，沒有改動這個檔案。`);
    if (!outDir && source === backup && fs.existsSync(file)) console.log('  （目前的檔案仍是上一次裁出的內容；不需要這個檔案的話，請自行刪除）');
    console.log(all.length ? `  檔案裡的縣市有：${all.slice(0, 30).join('、')}${all.length > 30 ? ' …' : ''}`
                          : '  找不到縣市欄位（需要 COUNTYNAME 之類），請看 lib/boundaries.js 的 KEYS');
    continue;
  }

  const out = {
    type: 'FeatureCollection',
    features: kept.map((f) => {
      const g = simplify > 0 ? simplifyGeometry(f.geometry, simplify) : f.geometry;
      return Object.assign({}, f, { geometry: Object.assign({}, g, { coordinates: round(g.coordinates) }) });
    })
  };
  const text = JSON.stringify(out);

  const target = outDir ? path.join(outDir, level + '.geojson') : file;
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  else if (!fs.existsSync(backup)) { fs.mkdirSync(backupDir, { recursive: true }); fs.copyFileSync(file, backup); }
  fs.writeFileSync(target, text);
  wroteAny = true;
  console.log(`${level}.geojson：${feats.length} → ${kept.length} 筆，${size(Buffer.byteLength(raw))} → ${size(Buffer.byteLength(text))}`);
}
if (wroteAny && !outDir) console.log(`\n完成。原始完整檔已備份在 ${backupDir}\n請重新啟動服務，瀏覽器按 F5。`);
else if (wroteAny) console.log(`\n完成，已輸出到 ${outDir}`);
