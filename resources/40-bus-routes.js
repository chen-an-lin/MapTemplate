'use strict';
/* ===== 範本 4：線（LineString）— 折線 + 類別設色 + 計算長度 ===== */
const repo = require('../lib/repo');
const { feature, featureCollection, lineLength } = require('../lib/geo');

const colors = {};
repo.ROUTES.forEach((r) => { colors[r.no] = r.color; });

module.exports = {
  id: 'bus_routes', name: '公車路線', group: '線圖層', order: 40, geometry: 'line',
  style: { weight: 5, colorBy: { field: 'route_no', title: '路線', map: colors } },
  popup_title: 'name',
  async generate() {
    return featureCollection(repo.ROUTES.map((r) =>
      feature({ type: 'LineString', coordinates: r.path },
        { route_no: r.no, name: r.name, length_km: Math.round(lineLength(r.path) / 100) / 10, waypoints: r.path.length }, r.no)));
  }
};
