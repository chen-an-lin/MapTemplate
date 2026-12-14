'use strict';
/* ===== 範本 7：面（Polygon）— 讀 town.geojson 的真實鄉鎮界線，用「點在面內」統計畜牧場數量 ===== */
const repo = require('../lib/repo');
const boundaries = require('../lib/boundaries');
const { feature, featureCollection, pointInGeometry, bboxOf } = require('../lib/geo');

module.exports = {
  id: 'towns', name: '鄉鎮統計（畜牧場數）', group: '面圖層', order: 70, geometry: 'polygon',
  style: {
    outline: '#4a5a59', fillOpacity: 0.55,
    colorBy: { field: 'farms', title: '畜牧場數', breaks: [4, 7, 10], colors: ['#ffffb2', '#fecc5c', '#fd8d3c', '#e31a1c'] }
  },
  popup_title: 'name',
  params: [
    { name: 'county', label: '縣市', type: 'select', empty_label: '全部縣市', match: boundaries.matchName,
      options: () => ['', ...boundaries.counties()], default: '' },
    { name: 'show_empty', label: '顯示沒有畜牧場的鄉鎮', type: 'select', options: ['否', '是'], default: '否' }
  ],
  async generate({ params }) {
    const farms = repo.FARMS.map((f) => ({ f, pt: [f.lng, f.lat] }));
    const feats = [];
    for (const t of boundaries.townRecords(params.county)) {
      const inside = farms.filter(({ pt }) =>
        pt[0] >= t.bbox[0] && pt[0] <= t.bbox[2] && pt[1] >= t.bbox[1] && pt[1] <= t.bbox[3] && pointInGeometry(pt, t.geometry));
      if (!inside.length && params.show_empty !== '是') continue;
      feats.push(feature(t.geometry,
        { name: t.name, county: t.county, farms: inside.length, heads: inside.reduce((n, x) => n + x.f.heads, 0),
          area_km2: Math.round(t.area_km2 * 10) / 10 }, t.code || t.name));
    }
    const meta = {};
    if (boundaries.isDemo()) meta.notice = '目前是示意界線，非官方資料；請放入 town.geojson（見 README）';
    return featureCollection(feats, meta);
  }
};
