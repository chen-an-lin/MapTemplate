'use strict';
/* =====================================================================
   範本：把圖片貼到地圖上（type: 'image'）
   圖片放在 static/images/（或外部網址），source 擇一：
     bounds  ：[西, 南, 東, 北]                          正北朝上，不旋轉
     corners ：[[經,緯] 左上, 右上, 右下, 左下]           可旋轉、傾斜、透視（梯形）
     gcps    ：[{ pixel: [x, y], lnglat: [經, 緯] }, …]   多點控制點，最小平方求轉換
               method: 'affine'（≥3 點）| 'projective'（≥4 點）| 'poly2'（≥6 點）
               pixel 以圖片左上角為 (0, 0)，往右 x 增加、往下 y 增加
   外部網址的圖片要用 gcps 時，請加 source.size: [寬, 高]（像素）。
   ===================================================================== */
const { build } = require('../lib/georef');
const { feature, featureCollection } = require('../lib/geo');
const path = require('path');

const OLD_MAP = {
  id: 'img_gcps', name: '舊地圖（多點控制點）', group: '圖片疊合', order: 97, type: 'image',
  source: {
    url: '/images/oldmap-gcps.svg',
    method: 'poly2',                      // 換成 'affine' 或 'projective' 比較 RMS 誤差（這張圖約 227 / 199 / 69 公尺）
    gcps: [
      { name: '民雄鄉', pixel: [599, 262], lnglat: [120.4296, 23.5513] },
      { name: '水上鄉', pixel: [474, 515], lnglat: [120.3970, 23.4270] },
      { name: '朴子市', pixel: [138, 403], lnglat: [120.2470, 23.4650] },
      { name: '大林鎮', pixel: [677, 161], lnglat: [120.4540, 23.6030] },
      { name: '新港鄉', pixel: [409, 228], lnglat: [120.3470, 23.5530] },
      { name: '太保市', pixel: [333, 433], lnglat: [120.3330, 23.4590] },
      { name: '溪口鄉', pixel: [543, 131], lnglat: [120.3980, 23.6060] },
      { name: '六腳鄉', pixel: [269, 348], lnglat: [120.2980, 23.4950] }
    ]
  }
};

module.exports = [
  {
    id: 'img_bounds', name: '規劃圖（範圍定位）', group: '圖片疊合', order: 95, type: 'image',
    source: { url: '/images/plan-bounds.svg', bounds: [120.40, 23.53, 120.46, 23.575], attribution: '示意圖' }
  },
  {
    id: 'img_corners', name: '廠區配置圖（四角點）', group: '圖片疊合', order: 96, type: 'image',
    source: {
      url: '/images/site-corners.svg',
      corners: [                            // 左上、右上、右下、左下
        [120.343026, 23.468030], [120.389030, 23.452564],
        [120.376974, 23.421970], [120.330970, 23.437436]
      ]
    }
  },
  OLD_MAP,

  // 控制點本身也做成一個點圖層：看每個點的殘差（轉換後的位置和指定位置差多少公尺）
  {
    id: 'img_gcps_points', name: '舊地圖控制點與殘差', group: '圖片疊合', order: 98, geometry: 'point',
    style: { radius: 7, colorBy: { field: 'residual_m', title: '殘差（公尺）', breaks: [50, 150], colors: ['#2e9e5b', '#e6c229', '#d64545'] } },
    popup_title: 'name',
    async generate() {
      const { points } = build(OLD_MAP, path.join(__dirname, '..', 'static'));
      return featureCollection(points.map((p, i) => feature({ type: 'Point', coordinates: p.lnglat },
        { name: p.label, pixel: p.pixel.join(', '), residual_m: p.residual_m, fitted_lnglat: p.predicted.join(', ') }, i + 1)));
    }
  }
];
