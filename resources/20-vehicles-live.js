'use strict';
/* ===== 範本 2：點（Point）— 即時資料（每次請求依時間計算位置）+ 自動更新 + 類別設色 ===== */
const repo = require('../lib/repo');
const { feature, featureCollection } = require('../lib/geo');

const colors = {};
repo.ROUTES.forEach((r) => { colors[r.no] = r.color; });

module.exports = {
  id: 'vehicles', name: '公車即時位置（示範）', group: '點圖層', order: 20, geometry: 'point',
  style: { radius: 8, colorBy: { field: 'route_no', title: '路線', map: colors } },
  popup_title: 'plate',
  refresh: 3,                                    // 秒；勾選後前端每 3 秒向後端重新取得
  async generate({ now }) {
    return featureCollection(repo.vehiclePositions(now).map((v) =>
      feature({ type: 'Point', coordinates: [v.lng, v.lat] },
        { plate: v.plate, route_no: v.route_no, direction: v.direction, speed_kmh: v.speed_kmh, heading: v.heading,
          updated_at: new Date(now).toISOString() }, v.id)));
  }
};
