'use strict';
/* 自我檢查：npm run check
   對每個向量資源呼叫 generate()，驗證輸出的 GeoJSON 結構、座標範圍、幾何類型是否與宣告相符，
   並試著輸出 CSV / KML。新增資源後建議跑一次。 */
const { resources, runResource } = require('../server');
const { toCsv, toKml } = require('../lib/formats');

const EXPECT = { point: ['Point', 'MultiPoint'], line: ['LineString', 'MultiLineString'], polygon: ['Polygon', 'MultiPolygon'] };
let failed = 0;
const fail = (id, msg) => { failed++; console.log(`  ✗ ${id}：${msg}`); };

function* coords(c) { if (typeof c[0] === 'number') yield c; else for (const x of c) yield* coords(x); }

(async () => {
  for (const r of resources.filter((x) => x.type === 'vector')) {
    const sp = new URLSearchParams(r.check_params || {});
    try {
      const fc = await runResource(r, sp);
      const ok = EXPECT[r.geometry];
      if (!ok) fail(r.id, `geometry 必須是 point / line / polygon（目前是 ${r.geometry}）`);
      let bad = 0;
      for (const f of fc.features) {
        if (!f.geometry || (ok && !ok.includes(f.geometry.type))) { bad++; continue; }
        for (const [x, y] of coords(f.geometry.coordinates)) {
          if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) bad++;
        }
      }
      if (bad) fail(r.id, `${bad} 個物件的幾何類型或座標不合法`);
      if (!fc.features.length) fail(r.id, '預設參數下沒有任何物件');
      if (toCsv(fc).split('\r\n').length < 2) fail(r.id, 'CSV 輸出為空');
      if (!toKml(fc, r.name, r.popup_title).includes('<Placemark>')) fail(r.id, 'KML 輸出為空');
      console.log(`  ✓ ${r.id.padEnd(20)} ${String(fc.features.length).padStart(4)} 筆  (${r.geometry})`);
    } catch (e) {
      fail(r.id, e.message);
    }
  }
  // 圖片資源：定位轉換在啟動時就算好（設定有錯會直接啟動失敗），這裡列出結果
  for (const r of resources.filter((x) => x.type === 'image')) {
    console.log(`  ✓ ${r.id.padEnd(20)} 圖片  ${r._image.info}`);
  }
  console.log(failed ? `\n${failed} 項失敗` : '\n全部通過');
  process.exit(failed ? 1 : 0);
})();
