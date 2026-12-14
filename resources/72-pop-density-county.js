'use strict';
/* ===== 範本 11：面（Polygon）— 縣市人口密度（人口數 ÷ 面積），依密度分級設色 ===== */
const boundaries = require('../lib/boundaries');
const population = require('../lib/population');
const { feature, featureCollection } = require('../lib/geo');

// 色階與級距（人/平方公里）；縣市與鄉鎮共用同一組，兩個圖層的顏色才能互相比較。要改級距就改這裡
const BREAKS = [50, 200, 1000, 4000, 10000];
const COLORS = ['#ffffb2', '#fed976', '#feb24c', '#fd8d3c', '#f03b20', '#bd0026'];

module.exports = {
  id: 'pop_density_county', name: '縣市人口密度', group: '人口統計', order: 72, geometry: 'polygon',
  style: {
    outline: '#555555', weight: 1.5, fillOpacity: 0.65,
    colorBy: { field: '人口密度', title: '人口密度 (人/km²)', breaks: BREAKS, colors: COLORS }
  },
  popup_title: '名稱',
  check_params: {},
  async generate() {
    const feats = [];
    let missing = 0, official = 0, computed = 0;
    const unmatched = [];
    const st = population.status();
    for (const c of boundaries.countyRecords()) {
      const published = population.officialCountyDensity(c.name);     // data/county-density.csv 的公布值
      let pop = null, dens;
      if (published !== null) {
        official++;
        dens = published;
        if (st.mode === 'file') pop = population.countyPopulation(c.name).pop;   // 人口數只在有人口檔時顯示（僅供參考）
      } else {
        computed++;
        unmatched.push(c.name);
        const r = population.countyPopulation(c.name);                // 沒有公布值：人口數 ÷ 面積
        pop = r.pop; missing += r.missing;
        dens = population.density(pop, c.area_km2);
      }
      feats.push(feature(c.geometry, {
        名稱: c.name, 人口數: pop, 面積_km2: Math.round(c.area_km2 * 10) / 10, 人口密度: dens,
        密度來源: published !== null ? '公布值' : '人口數÷面積', 統計年月: st.period || ''
      }, c.code || c.name));
    }

    const ds = population.officialDensityStatus();
    let meta;
    if (feats.length && !computed) {                                  // 全部都有公布值：不需要人口檔
      meta = { info: `人口密度採用公布值（data/county-density.csv，${official} 個縣市）` };
      if (boundaries.isDemo()) meta.notice = '目前是示意界線，非官方資料';
    } else {
      meta = population.messages(missing);
      if (official) meta.info = [meta.info, `${official} 個縣市採用公布值`].filter(Boolean).join('；');
      // 說明為什麼有縣市沒用到公布值
      if (ds.error) meta.notice = `縣市密度檔讀取失敗：${ds.error}（改用人口數÷面積）`;
      else if (!ds.exists) meta.notice = '找不到 data/county-density.csv，改用人口數÷面積計算';
      else if (feats.length) meta.notice = `公布值檔（${ds.count} 筆）找不到這些縣市：${unmatched.slice(0, 5).join('、')}${unmatched.length > 5 ? ' 等' : ''}（名稱不一致？）`
        + (meta.notice ? '；' + meta.notice : '');
    }
    if (!feats.length && !meta.notice) meta.notice = '沒有縣市界線：請放入 data/boundaries/county.geojson（見 README）';
    return featureCollection(feats, meta);
  }
};
module.exports.BREAKS = BREAKS;
module.exports.COLORS = COLORS;
