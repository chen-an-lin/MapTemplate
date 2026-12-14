'use strict';
/* ===== 範本 12：面（Polygon）— 鄉鎮市區人口密度；可只看某個縣市；沒選縣市時依地圖範圍載入 ===== */
const boundaries = require('../lib/boundaries');
const population = require('../lib/population');
const { feature, featureCollection, bboxIntersects } = require('../lib/geo');
const { BREAKS, COLORS } = require('./72-pop-density-county');   // 與縣市圖層共用色階

module.exports = {
  id: 'pop_density_town', name: '鄉鎮市區人口密度', group: '人口統計', order: 74, geometry: 'polygon',
  style: {
    outline: '#555555', weight: 1, fillOpacity: 0.65,
    colorBy: { field: '人口密度', title: '人口密度 (人/km²)', breaks: BREAKS, colors: COLORS }
  },
  popup_title: '名稱',
  bbox: true,        // 沒選縣市時，只向後端取目前畫面範圍內的鄉鎮；選了縣市則回傳該縣市全部
  fit: true,
  params: [
    { name: 'county', label: '縣市', type: 'select', empty_label: '全部縣市', match: boundaries.matchName,
      options: () => ['', ...boundaries.counties()], default: '' }
  ],
  async generate({ bbox, params }) {
    const useBbox = bbox && !params.county;
    const feats = [];
    let missing = 0;
    for (const t of boundaries.townRecords(params.county)) {
      if (useBbox && !bboxIntersects(t.bbox, bbox)) continue;
      const pop = population.townPopulation(t);
      if (pop === null) missing++;
      feats.push(feature(t.geometry, {
        名稱: t.name, 縣市: t.county, 人口數: pop, 面積_km2: Math.round(t.area_km2 * 10) / 10,
        人口密度: population.density(pop, t.area_km2), 統計年月: (population.status().period || '')
      }, t.code || t.name));
    }
    return featureCollection(feats, population.messages(missing));
  }
};
