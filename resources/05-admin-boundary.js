'use strict';
/* ===== 範本：行政區界線 — 縣市 → 鄉鎮市區 → 村里 連動選單，選了就在地圖上框出邊界並縮放過去 ===== */
const boundaries = require('../lib/boundaries');
const { featureCollection } = require('../lib/geo');

module.exports = {
  id: 'admin_boundary', name: '行政區界線', group: '行政區', order: 5, geometry: 'polygon',
  style: {
    weight: 3, fillOpacity: 0.08, interactive: false,       // interactive:false：不攔截點擊，下方圖層仍可點選
    label: 'name',                                          // 在界線中央顯示名稱
    colorBy: { field: 'level', title: '層級', map: { '縣市': '#2e86ab', '鄉鎮市區': '#d1495b', '村里': '#6a994e' } }
  },
  popup_title: 'name',
  fit: true,                                                // 選擇後自動縮放（縮放到「最後選的那一層」，見 generate 的 focus）
  default_on: true,
  check_params: { county: '嘉義縣', town: '民雄鄉' },        // npm run check 用的測試參數
  params: [
    { name: 'county', label: '縣市', type: 'select', empty_label: '請選擇縣市', options: () => ['', ...boundaries.counties()], match: boundaries.matchName, default: '' },
    // depends_on：縣市改變時，前端會向後端重新取得鄉鎮清單
    { name: 'town', label: '鄉鎮市區', type: 'select', depends_on: 'county', empty_label: '（整個縣市）',
      options: (p) => ['', ...boundaries.towns(p && p.county)], match: boundaries.matchName, default: '' },
    // visible：沒有 village.geojson 時，介面上不顯示這個選單
    { name: 'village', label: '村里', type: 'select', depends_on: 'town', empty_label: '（整個鄉鎮市區）',
      visible: () => boundaries.hasVillages(),
      options: (p) => ['', ...boundaries.villages(p && p.county, p && p.town)], match: boundaries.matchName, default: '' }
  ],
  async generate({ params }) {
    const feats = [];
    if (params.county) {
      feats.push(...boundaries.countyFeatures(params.county));            // 先畫縣市（在下層）
      if (params.town) feats.push(...boundaries.townFeatures(params.county, params.town));   // 再畫鄉鎮（在上層）
      if (params.town && params.village) feats.push(...boundaries.villageFeatures(params.county, params.town, params.village));  // 最後畫村里
    }
    if (feats.length) feats[feats.length - 1].focus = true;     // focus：前端縮放時只看最後（最細）的那一層
    const meta = {};
    if (boundaries.isDemo()) meta.notice = '目前是示意界線，非官方資料；請放入官方界線檔（見 README）';
    else if (boundaries.isDerived() && params.county) meta.notice = '沒有縣市界線檔，目前以該縣市的鄉鎮界線代替';
    return featureCollection(feats, meta);
  }
};
