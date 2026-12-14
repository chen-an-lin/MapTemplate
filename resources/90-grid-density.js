'use strict';
/* ===== 範本 9：面（Polygon）— 網格統計：把點聚合成方格，依數量設色（參數：格子大小） ===== */
const repo = require('../lib/repo');
const { feature, featureCollection, r6 } = require('../lib/geo');

module.exports = {
  id: 'grid_density', name: '畜牧場密度網格', group: '面圖層', order: 90, geometry: 'polygon',
  style: {
    outline: '#6b7776', weight: 1, fillOpacity: 0.6,
    colorBy: { field: 'farms', title: '畜牧場數', breaks: [2, 4, 7, 11], colors: ['#ffffcc', '#c2e699', '#78c679', '#31a354', '#006837'] }
  },
  popup_title: 'cell',
  params: [{ name: 'cell_km', label: '格子邊長（公里）', type: 'number', min: 1, max: 20, step: 1, default: 4 }],
  async generate({ params }) {
    const dLat = params.cell_km / 111.32;
    const dLng = params.cell_km / (111.32 * Math.cos((23.5 * Math.PI) / 180));
    const cells = new Map();
    for (const f of repo.FARMS) {
      const ix = Math.floor(f.lng / dLng), iy = Math.floor(f.lat / dLat), key = ix + ',' + iy;
      const c = cells.get(key) || { ix, iy, farms: 0, heads: 0 };
      c.farms += 1; c.heads += f.heads;
      cells.set(key, c);
    }
    return featureCollection([...cells.values()].map((c, i) => {
      const w = r6(c.ix * dLng), s = r6(c.iy * dLat), e = r6((c.ix + 1) * dLng), n = r6((c.iy + 1) * dLat);
      return feature({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
        { cell: `${c.ix},${c.iy}`, farms: c.farms, heads: c.heads, cell_km: params.cell_km }, i + 1);
    }), { cell_km: params.cell_km });
  }
};
