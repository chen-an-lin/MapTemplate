'use strict';
/* ===== 範本 3：點（Point）— 數值分級設色（colorBy.breaks / colors） ===== */
const repo = require('../lib/repo');
const { feature, featureCollection } = require('../lib/geo');

module.exports = {
  id: 'stations', name: '空氣品質監測站（PM2.5）', group: '點圖層', order: 30, geometry: 'point',
  style: {
    radius: 10,
    // colors 的數量 = breaks 的數量 + 1：<15、15–35、35–55、55–71、≥71
    colorBy: { field: 'pm25', title: 'PM2.5 (μg/m³)', breaks: [15, 35, 55, 71],
               colors: ['#2e9e5b', '#e6c229', '#f28c28', '#d64545', '#8e44ad'] }
  },
  popup_title: 'name',
  refresh: 10,
  async generate({ now }) {
    return featureCollection(repo.stationReadings(now).map((s) =>
      feature({ type: 'Point', coordinates: [s.lng, s.lat] },
        { name: s.name, pm25: s.pm25, updated_at: new Date(now).toISOString() }, s.id)));
  }
};
