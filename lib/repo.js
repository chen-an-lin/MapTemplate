'use strict';
/* =====================================================================
   資料存取層（Repository）
   這個範本用「程式即時產生」的示範資料。接正式系統時，只要把這裡的函式
   改成查你的資料庫（SQL Server / PostgreSQL / MySQL…），資源檔（resources/*.js）完全不用改。
   ===================================================================== */
const { mulberry32, inBbox, pointAlong, lineLength } = require('./geo');

const TOWNS = [
  { name: '民雄鄉', center: [120.4296, 23.5513] }, { name: '水上鄉', center: [120.3970, 23.4270] },
  { name: '朴子市', center: [120.2470, 23.4650] }, { name: '大林鎮', center: [120.4540, 23.6030] },
  { name: '新港鄉', center: [120.3470, 23.5530] }, { name: '太保市', center: [120.3330, 23.4590] },
  { name: '溪口鄉', center: [120.3980, 23.6060] }, { name: '六腳鄉', center: [120.2980, 23.4950] }
];
const FARM_TYPES = ['豬', '雞', '牛', '羊'];

/* ---------- 畜牧場（60 筆，固定亂數種子，每次啟動都一樣） ---------- */
const FARMS = (() => {
  const rnd = mulberry32(7);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const rows = [];
  for (let i = 1; i <= 60; i++) {
    const t = pick(TOWNS);
    const owner = pick([...'陳林張黃李王吳劉']) + pick(['慶華', '惠美', '峻德', '義雄', '建宏']);
    rows.push({
      id: i, name: owner + '畜牧場', reg: '嘉牧登字第' + String(i).padStart(5, '0') + '號',
      town: t.name, type: pick(FARM_TYPES), owner,
      status: pick(['有效', '有效', '有效', '輔導中']),
      heads: 100 + Math.floor(rnd() * 900),
      lng: Math.round((t.center[0] + (rnd() - 0.5) * 0.05) * 1e6) / 1e6,
      lat: Math.round((t.center[1] + (rnd() - 0.5) * 0.05) * 1e6) / 1e6
    });
  }
  return rows;
})();

function queryFarms({ bbox, q, town, type, status, limit = 5000 } = {}) {
  const kw = q ? String(q).toLowerCase() : '';
  return FARMS.filter((f) =>
    (!bbox || inBbox([f.lng, f.lat], bbox)) &&
    (!town || f.town === town) && (!type || f.type === type) && (!status || f.status === status) &&
    (!kw || [f.name, f.owner, f.reg].some((s) => s.toLowerCase().includes(kw)))
  ).slice(0, limit);
}

/* ---------- 空氣品質監測站（讀數隨時間變化，模擬即時資料） ---------- */
const STATIONS = [
  ['嘉義站', 120.4411, 23.4793, 18], ['檜意森活村', 120.4580, 23.4838, 20], ['嘉義公園', 120.4620, 23.4833, 16],
  ['民雄', 120.4296, 23.5513, 28], ['大林', 120.4540, 23.6030, 34], ['溪口', 120.3980, 23.6060, 30],
  ['新港', 120.3470, 23.5530, 24], ['六腳', 120.2980, 23.4950, 26], ['朴子', 120.2470, 23.4650, 38],
  ['太保', 120.3330, 23.4590, 22], ['水上', 120.3970, 23.4270, 32], ['東石', 120.1470, 23.4560, 15]
].map(([name, lng, lat, base], i) => ({ id: i + 1, name, lng, lat, base, phase: i * 0.9 }));

function stationReadings(now = Date.now()) {
  const t = now / 600000; // 約每 10 分鐘一個週期
  return STATIONS.map((s) => ({
    ...s, pm25: Math.max(3, Math.round((s.base + 12 * Math.sin(t + s.phase) + 4 * Math.sin(t * 3.1 + s.phase)) * 10) / 10)
  }));
}

/* ---------- 公車路線（折線） ---------- */
const ROUTES = [
  { no: 'BR1', name: '嘉義站－故宮南院', color: '#d1495b',
    path: [[120.4411, 23.4793], [120.4000, 23.4720], [120.3600, 23.4680], [120.3369, 23.4636]] },
  { no: 'BR2', name: '嘉義站－檜意森活村－嘉義公園', color: '#2e86ab',
    path: [[120.4411, 23.4793], [120.4500, 23.4800], [120.4580, 23.4838], [120.4620, 23.4833]] },
  { no: 'BR3', name: '民雄－大林', color: '#6a994e',
    path: [[120.4296, 23.5513], [120.4400, 23.5700], [120.4480, 23.5880], [120.4540, 23.6030]] },
  { no: 'BR4', name: '朴子－東石', color: '#9b5de5',
    path: [[120.2470, 23.4650], [120.2200, 23.4620], [120.1800, 23.4590], [120.1470, 23.4560]] }
];

/** 各路線上的車輛位置：依「現在時間」沿路線往返行駛（示範用，每次請求結果不同） */
function vehiclePositions(now = Date.now(), speedMps = 20) {
  const out = [];
  ROUTES.forEach((r, ri) => {
    const len = lineLength(r.path);
    for (let k = 0; k < 2; k++) {
      const d = ((now / 1000) * speedMps + (len * 0.5 * k) + ri * 700) % (2 * len);
      const forward = d <= len;
      const along = forward ? d : 2 * len - d;
      const pa = pointAlong(r.path, along);
      out.push({
        id: `${r.no}-${k + 1}`, plate: `${r.no}-${String(100 + ri * 10 + k)}`, route_no: r.no,
        direction: forward ? '去程' : '回程', speed_kmh: Math.round(speedMps * 3.6),
        heading: Math.round((forward ? pa.bearing : (pa.bearing + 180) % 360)), lng: pa.point[0], lat: pa.point[1]
      });
    }
  });
  return out;
}

module.exports = { TOWNS, FARM_TYPES, FARMS, queryFarms, STATIONS, stationReadings, ROUTES, vehiclePositions };
