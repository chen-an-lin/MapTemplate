'use strict';
/* ===== 範本 6：線（LineString）— 兩組點資料做運算：每間畜牧場連到最近的監測站 ===== */
const repo = require('../lib/repo');
const { feature, featureCollection, haversine } = require('../lib/geo');

module.exports = {
  id: 'farm_station_links', name: '畜牧場 → 最近監測站', group: '線圖層', order: 60, geometry: 'line',
  style: {
    weight: 2,
    colorBy: { field: 'distance_m', title: '距離 (公尺)', breaks: [3000, 6000, 10000],
               colors: ['#2e9e5b', '#e6c229', '#f28c28', '#d64545'] }
  },
  popup_title: 'farm',
  params: [{ name: 'town', label: '鄉鎮', type: 'select', options: () => ['', ...repo.TOWNS.map((t) => t.name)], default: '' }],
  async generate({ params }) {
    const feats = repo.queryFarms({ town: params.town }).map((f) => {
      const here = [f.lng, f.lat];
      let best = null, bestD = Infinity;
      for (const s of repo.STATIONS) {
        const d = haversine(here, [s.lng, s.lat]);
        if (d < bestD) { bestD = d; best = s; }
      }
      return feature({ type: 'LineString', coordinates: [here, [best.lng, best.lat]] },
        { farm: f.name, station: best.name, distance_m: Math.round(bestD) }, f.id);
    });
    return featureCollection(feats);
  }
};
