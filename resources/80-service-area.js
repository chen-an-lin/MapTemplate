'use strict';
/* ===== 範本 8：面（Polygon）— 緩衝區（Buffer）：依參數半徑，圍出每間畜牧場的影響範圍 ===== */
const repo = require('../lib/repo');
const { feature, featureCollection, circle } = require('../lib/geo');

module.exports = {
  id: 'service_area', name: '畜牧場影響範圍（緩衝區）', group: '面圖層', order: 80, geometry: 'polygon',
  style: { color: '#d1495b', fillOpacity: 0.18, weight: 2 },
  popup_title: 'name',
  params: [
    { name: 'radius', label: '半徑（公尺）', type: 'number', min: 100, max: 5000, step: 100, default: 1000 },
    { name: 'status', label: '狀態', type: 'select', options: ['', '有效', '輔導中'], default: '輔導中' }
  ],
  async generate({ params }) {
    return featureCollection(repo.queryFarms({ status: params.status }).map((f) =>
      feature({ type: 'Polygon', coordinates: circle([f.lng, f.lat], params.radius, 48) },
        { name: f.name, status: f.status, radius_m: params.radius,
          area_km2: Math.round(Math.PI * (params.radius / 1000) ** 2 * 100) / 100 }, f.id)));
  }
};
