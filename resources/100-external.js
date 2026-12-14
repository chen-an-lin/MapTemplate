'use strict';
/* ===== 範本 10：線上圖資（不經過後端產生）— WMTS / XYZ 圖磚、WMS ===== */
module.exports = [
  {
    id: 'luimap', name: '國土利用現況（WMTS 圖磚）', group: '線上圖資', order: 100, type: 'tile',
    source: { url: 'https://wmts.nlsc.gov.tw/wmts/LUIMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
              attribution: '© 內政部國土測繪中心', maxZoom: 18 }
  },
  {
    id: 'wms_demo', name: 'WMS 示範（OSM-WMS）', group: '線上圖資', order: 101, type: 'wms',
    source: { url: 'https://ows.terrestris.de/osm/service', layers: 'OSM-WMS', format: 'image/png',
              attribution: '© terrestris / OpenStreetMap' }
  }
];
