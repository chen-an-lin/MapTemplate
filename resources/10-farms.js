'use strict';
/* ===== 範本 1：點（Point）— 資料庫查詢 + 參數篩選 + bbox + 叢集 ===== */
const repo = require('../lib/repo');
const { feature, featureCollection } = require('../lib/geo');
const LIMIT = 5000;

module.exports = {
  id: 'farms', name: '畜牧場', group: '點圖層', order: 10, geometry: 'point',
  style: { color: '#8B4513', cluster: true },     // cluster：點多時合併顯示
  popup_title: 'name',                            // popup 標題欄位
  bbox: true,                                     // 地圖移動時，只向後端取目前範圍的資料
  default_on: true,
  params: [                                       // 前端會自動長出對應的篩選控制項
    { name: 'town', label: '鄉鎮', type: 'select', options: () => ['', ...repo.TOWNS.map((t) => t.name)], default: '' },
    { name: 'type', label: '飼養種類', type: 'select', options: ['', ...repo.FARM_TYPES], default: '' },
    { name: 'status', label: '狀態', type: 'select', options: ['', '有效', '輔導中'], default: '' },
    { name: 'q', label: '關鍵字', type: 'text', placeholder: '名稱／負責人／登記證號' }
  ],
  async generate({ bbox, params }) {
    const rows = repo.queryFarms({ bbox, limit: LIMIT, ...params });
    return featureCollection(
      rows.map((f) => feature({ type: 'Point', coordinates: [f.lng, f.lat] },
        { id: f.id, name: f.name, reg: f.reg, town: f.town, type: f.type, owner: f.owner, status: f.status, heads: f.heads }, f.id)),
      { truncated: rows.length >= LIMIT }
    );
  }
};
