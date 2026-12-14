'use strict';
/* ===== 範本 5：線（LineString）— 程式產生的軌跡（隨機漫步），參數：種子、點數 ===== */
const { feature, featureCollection, destination, lineLength, mulberry32 } = require('../lib/geo');

module.exports = {
  id: 'gps_track', name: 'GPS 軌跡（隨機產生）', group: '線圖層', order: 50, geometry: 'line',
  style: { color: '#e76f51', weight: 4 },
  popup_title: 'name',
  params: [
    { name: 'seed', label: '亂數種子', type: 'number', min: 1, max: 999, step: 1, default: 1 },
    { name: 'points', label: '點數', type: 'number', min: 20, max: 1000, step: 20, default: 200 }
  ],
  async generate({ params }) {
    const rnd = mulberry32(params.seed);
    let p = [120.4411, 23.4793];             // 起點：嘉義火車站
    let heading = rnd() * 360;
    const coords = [p];
    for (let i = 1; i < params.points; i++) {
      heading = (heading + (rnd() - 0.5) * 50 + 360) % 360;   // 方向緩慢偏移
      p = destination(p, 30 + rnd() * 40, heading);            // 每步 30–70 公尺
      coords.push(p);
    }
    return featureCollection([feature({ type: 'LineString', coordinates: coords },
      { name: `軌跡 #${params.seed}`, seed: params.seed, points: coords.length,
        distance_km: Math.round(lineLength(coords) / 10) / 100 })]);
  }
};
